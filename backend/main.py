import os
import shutil
import tempfile
import json
from typing import List, Optional, Dict, Any
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from backend.geometry import generate_naca4, calculate_y_plus
from backend.engine import MeshEngine

app = FastAPI(title="AeroMesh 2D Pro CAD & CFD Engine", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

mesh_engine = MeshEngine()
UPLOAD_DIR = os.path.join(tempfile.gettempdir(), "aeromesh_uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

class NACAProfileRequest(BaseModel):
    code: str = Field(default="0012")
    num_points: int = Field(default=80, ge=20, le=300)
    chord: float = Field(default=1.0, gt=0.0)

class YPlusRequest(BaseModel):
    velocity: float = Field(default=30.0, gt=0.0, description="Freestream velocity in m/s")
    chord: float = Field(default=1.0, gt=0.0, description="Reference chord / length in m")
    density: float = Field(default=1.225, gt=0.0, description="Density in kg/m^3")
    viscosity: float = Field(default=1.789e-5, gt=0.0, description="Dynamic viscosity in kg/(m*s)")
    target_y_plus: float = Field(default=1.0, gt=0.0, description="Target y+ (e.g. 1 for SST, 30 for wall func)")

class MeshGenerationRequest(BaseModel):
    cad_file_token: Optional[str] = None
    scale_factor: float = Field(default=1.0, gt=0.0, description="Scale factor applied to CAD (e.g. 0.001 for mm to m)")
    create_enclosure: bool = False
    airfoil_code: Optional[str] = "0012"
    custom_coords: Optional[List[List[float]]] = None
    domain_radius: float = Field(default=12.0, gt=0.001)
    farfield_lc: float = Field(default=0.8, gt=0.0001)
    default_lc: float = Field(default=0.04, gt=0.00001)
    curve_sizes: Optional[Dict[str, float]] = None
    curve_boundary_types: Optional[Dict[str, str]] = None
    enable_bl: bool = True
    bl_wall_curves: Optional[List[int]] = None
    first_layer_height: float = Field(default=0.001, gt=1e-7)
    growth_rate: float = Field(default=1.2, ge=1.0, le=2.5)
    bl_layers: int = Field(default=12, ge=1, le=50)
    wake_refine: bool = False
    wake_box: Optional[Dict[str, float]] = None
    recombine_quads: bool = False
    export_format: Optional[str] = "openfoam"

@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "AeroMesh 2D Pro Engine"}

@app.post("/api/cad/upload")
async def upload_cad_file(
    file: UploadFile = File(...),
    scale_factor: float = Form(default=1.0)
):
    filename = file.filename or "geometry.iges"
    ext = os.path.splitext(filename)[1].lower()
    if ext not in [".iges", ".igs", ".step", ".stp", ".brep"]:
        raise HTTPException(status_code=400, detail="Only IGES (.iges, .igs) or STEP (.step, .stp) files are supported.")

    token = f"cad_{tempfile.gettempprefix()}_{os.urandom(8).hex()}{ext}"
    dest_path = os.path.join(UPLOAD_DIR, token)

    with open(dest_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    try:
        inspect_data = mesh_engine.parse_cad_boundaries(dest_path, scale_factor=scale_factor)
        inspect_data["token"] = token
        inspect_data["filename"] = filename
        return inspect_data
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to inspect CAD file: {str(e)}")

@app.post("/api/cfd/yplus")
def compute_yplus(req: YPlusRequest):
    try:
        return calculate_y_plus(
            velocity=req.velocity,
            chord=req.chord,
            density=req.density,
            viscosity=req.viscosity,
            target_y_plus=req.target_y_plus
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/airfoil/naca")
def get_naca_coordinates(req: NACAProfileRequest):
    coords = generate_naca4(req.code, req.num_points, req.chord)
    return {"code": req.code, "chord": req.chord, "num_points": len(coords), "coordinates": coords}

@app.post("/api/mesh/generate")
def generate_mesh(req: MeshGenerationRequest):
    try:
        cad_path = None
        if req.cad_file_token:
            potential_path = os.path.join(UPLOAD_DIR, req.cad_file_token)
            if os.path.exists(potential_path):
                cad_path = potential_path

        coords = None
        if not cad_path:
            if req.custom_coords and len(req.custom_coords) >= 3:
                coords = [(pt[0], pt[1]) for pt in req.custom_coords]
            else:
                coords = generate_naca4(req.airfoil_code or "0012", 80, 1.0)

        temp_export = None
        if req.export_format:
            fmt = req.export_format.lower()
            ext = ".msh" if fmt in ["openfoam", "msh2", "msh4"] else f".{fmt}"
            fd, temp_export = tempfile.mkstemp(suffix=ext, prefix="aeromesh_")
            os.close(fd)

        c_sizes = {int(k): float(v) for k, v in (req.curve_sizes or {}).items()}
        c_types = {int(k): str(v) for k, v in (req.curve_boundary_types or {}).items()}

        result = mesh_engine.generate_cad_mesh(
            cad_file_path=cad_path,
            scale_factor=req.scale_factor,
            airfoil_coords=coords,
            create_enclosure=req.create_enclosure,
            domain_radius=req.domain_radius,
            farfield_lc=req.farfield_lc,
            default_lc=req.default_lc,
            curve_sizes=c_sizes,
            curve_boundary_types=c_types,
            enable_bl=req.enable_bl,
            bl_wall_curves=req.bl_wall_curves,
            first_layer_height=req.first_layer_height,
            growth_rate=req.growth_rate,
            bl_layers=req.bl_layers,
            wake_refine=req.wake_refine,
            wake_box=req.wake_box,
            recombine_quads=req.recombine_quads,
            export_format=req.export_format,
            export_path=temp_export
        )

        return result
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Meshing failed: {str(e)}")

@app.get("/api/mesh/download")
def download_mesh(file_path: str, format_name: str = "mesh"):
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Requested mesh file not found.")
    filename = f"aeromesh_{format_name}.{os.path.basename(file_path).split('.')[-1]}"
    return FileResponse(file_path, filename=filename, media_type="application/octet-stream")
