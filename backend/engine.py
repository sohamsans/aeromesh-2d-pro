import os
import math
import threading
import tempfile
from typing import List, Dict, Any, Optional, Tuple
import gmsh
import numpy as np

# Global threading lock for Gmsh kernel safety
GMSH_LOCK = threading.Lock()

class MeshEngine:
    def __init__(self):
        pass

    @staticmethod
    def calculate_bl_thickness(first_layer: float, growth_rate: float, num_layers: int) -> float:
        """Calculates total boundary layer thickness using geometric progression formula."""
        if abs(growth_rate - 1.0) < 1e-6:
            return float(first_layer * num_layers)
        else:
            return float(first_layer * ((growth_rate**num_layers - 1.0) / (growth_rate - 1.0)))

    def parse_cad_boundaries(self, cad_file_path: str, scale_factor: float = 1.0) -> Dict[str, Any]:
        """
        Loads an IGES or STEP file, applies optional scale factor (e.g. 0.001 to convert mm to meters),
        extracts 2D boundary curves, lengths, midpoints, and 30-point parametric coordinates.
        """
        with GMSH_LOCK:
            gmsh.initialize(interruptible=False)
            try:
                gmsh.option.setNumber("General.Terminal", 1)
                gmsh.option.setNumber("General.AbortOnError", 0)
                gmsh.option.setNumber("Geometry.OCCAutoFix", 1)
                gmsh.model.add("cad_inspect")

                shapes = gmsh.model.occ.importShapes(cad_file_path)
                if abs(scale_factor - 1.0) > 1e-9 and scale_factor > 0:
                    gmsh.model.occ.dilate(shapes, 0.0, 0.0, 0.0, scale_factor, scale_factor, scale_factor)

                gmsh.model.occ.synchronize()

                surfaces = [s[1] for s in gmsh.model.getEntities(dim=2)]
                curves = [c[1] for c in gmsh.model.getEntities(dim=1)]

                model_bbox = gmsh.model.getBoundingBox(-1, -1)
                width = float(model_bbox[3] - model_bbox[0])
                height = float(model_bbox[4] - model_bbox[1])
                max_span = max(width, height, 0.001)

                suggested_lc = float(round(max_span * 0.03, 4))
                suggested_farfield = float(round(max_span * 0.15, 4))
                suggested_first_layer = float(round(max_span * 0.0005, 6))

                bbox_dict = {
                    "min_x": float(model_bbox[0]),
                    "min_y": float(model_bbox[1]),
                    "max_x": float(model_bbox[3]),
                    "max_y": float(model_bbox[4]),
                    "width": width,
                    "height": height,
                    "max_span": max_span,
                    "suggested_lc": suggested_lc,
                    "suggested_farfield": suggested_farfield,
                    "suggested_first_layer": suggested_first_layer,
                    "scale_factor_applied": scale_factor
                }

                boundaries = []
                for ctag in curves:
                    bounds = gmsh.model.getParametrizationBounds(1, ctag)
                    u_min, u_max = float(bounds[0][0]), float(bounds[1][0])
                    ts = np.linspace(u_min, u_max, 30)
                    pts = []
                    for t in ts:
                        val = gmsh.model.getValue(1, ctag, [float(t)])
                        pts.append([float(val[0]), float(val[1])])
                    
                    mid_val = gmsh.model.getValue(1, ctag, [float((u_min + u_max) / 2.0)])
                    c_len = 0.0
                    for i in range(len(pts) - 1):
                        c_len += math.hypot(pts[i+1][0] - pts[i][0], pts[i+1][1] - pts[i][1])

                    boundaries.append({
                        "tag": int(ctag),
                        "length": float(round(c_len, 4)),
                        "midpoint": [float(round(mid_val[0], 4)), float(round(mid_val[1], 4))],
                        "points": pts,
                        "suggested_type": "walls"
                    })

                return {
                    "success": True,
                    "num_surfaces": len(surfaces),
                    "num_curves": len(curves),
                    "bbox": bbox_dict,
                    "boundaries": boundaries
                }
            finally:
                gmsh.finalize()

    def generate_cad_mesh(
        self,
        cad_file_path: Optional[str] = None,
        scale_factor: float = 1.0,
        airfoil_coords: Optional[List[Tuple[float, float]]] = None,
        create_enclosure: bool = False,
        domain_radius: float = 12.0,
        farfield_lc: float = 0.8,
        default_lc: float = 0.04,
        curve_sizes: Optional[Dict[int, float]] = None,
        curve_boundary_types: Optional[Dict[int, str]] = None,
        enable_bl: bool = True,
        bl_wall_curves: Optional[List[int]] = None,
        first_layer_height: float = 0.001,
        growth_rate: float = 1.2,
        bl_layers: int = 12,
        wake_refine: bool = False,
        wake_box: Optional[Dict[str, float]] = None,
        recombine_quads: bool = False,
        export_format: Optional[str] = None,
        export_path: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Unified meshing engine returning element-level metrics for real-time quality heatmaps.
        Supports automatic or custom geometry scaling (e.g. 0.001 to convert mm to meters).
        """
        curve_sizes = curve_sizes or {}
        curve_boundary_types = curve_boundary_types or {}

        with GMSH_LOCK:
            gmsh.initialize(interruptible=False)
            try:
                gmsh.option.setNumber("General.Terminal", 1)
                gmsh.option.setNumber("General.AbortOnError", 0)
                gmsh.option.setNumber("Geometry.OCCAutoFix", 1)
                gmsh.model.add("aeromesh_2d")

                domain_surfaces = []

                if cad_file_path and os.path.exists(cad_file_path):
                    shapes = gmsh.model.occ.importShapes(cad_file_path)
                    if abs(scale_factor - 1.0) > 1e-9 and scale_factor > 0:
                        gmsh.model.occ.dilate(shapes, 0.0, 0.0, 0.0, scale_factor, scale_factor, scale_factor)

                    gmsh.model.occ.synchronize()

                    surfaces = [s[1] for s in gmsh.model.getEntities(dim=2)]

                    if create_enclosure and surfaces:
                        cad_bbox = gmsh.model.getBoundingBox(-1, -1)
                        cx = (cad_bbox[0] + cad_bbox[3]) / 2.0
                        cy = (cad_bbox[1] + cad_bbox[4]) / 2.0
                        
                        circle_disk = gmsh.model.occ.addDisk(cx, cy, 0.0, domain_radius, domain_radius)
                        cut_res, _ = gmsh.model.occ.cut([(2, circle_disk)], [(2, s) for s in surfaces])
                        gmsh.model.occ.synchronize()
                        domain_surfaces = [item[1] for item in cut_res if item[0] == 2]
                    else:
                        domain_surfaces = surfaces
                else:
                    airfoil_coords = airfoil_coords or []
                    circle_disk = gmsh.model.occ.addDisk(0.0, 0.0, 0.0, domain_radius, domain_radius)
                    point_tags = [gmsh.model.occ.addPoint(pt[0], pt[1], 0.0, default_lc) for pt in airfoil_coords]
                    if point_tags and point_tags[0] != point_tags[-1]:
                        point_tags.append(point_tags[0])
                    
                    airfoil_spline = gmsh.model.occ.addBSpline(point_tags)
                    airfoil_wire = gmsh.model.occ.addWire([airfoil_spline])
                    airfoil_face = gmsh.model.occ.addPlaneSurface([airfoil_wire])
                    cut_res, _ = gmsh.model.occ.cut([(2, circle_disk)], [(2, airfoil_face)])
                    gmsh.model.occ.synchronize()
                    domain_surfaces = [cut_res[0][1]]

                gmsh.model.occ.synchronize()
                
                all_curves = [c[1] for c in gmsh.model.getEntities(dim=1)]
                boundaries_info = []

                boundary_groups = {
                    "walls": [],
                    "inlet": [],
                    "outlet": [],
                    "farfield": [],
                    "symmetry": []
                }

                model_bbox = gmsh.model.getBoundingBox(-1, -1)
                max_extent = max(abs(model_bbox[0]), abs(model_bbox[1]), abs(model_bbox[3]), abs(model_bbox[4]))

                for ctag in all_curves:
                    bounds = gmsh.model.getParametrizationBounds(1, ctag)
                    u_min, u_max = float(bounds[0][0]), float(bounds[1][0])
                    ts = np.linspace(u_min, u_max, 30)
                    pts = []
                    for t in ts:
                        val = gmsh.model.getValue(1, ctag, [float(t)])
                        pts.append([float(val[0]), float(val[1])])
                    
                    assigned_type = curve_boundary_types.get(ctag) or curve_boundary_types.get(str(ctag))
                    if not assigned_type:
                        bbox = gmsh.model.getBoundingBox(1, ctag)
                        max_d = max(abs(bbox[0]), abs(bbox[1]), abs(bbox[3]), abs(bbox[4]))
                        if max_d >= max_extent * 0.85:
                            assigned_type = "farfield"
                        else:
                            assigned_type = "walls"

                    if assigned_type not in boundary_groups:
                        boundary_groups[assigned_type] = []
                    boundary_groups[assigned_type].append(ctag)

                    boundaries_info.append({
                        "tag": int(ctag),
                        "type": assigned_type,
                        "points": pts
                    })

                # Apply Local Curve Sizing via Distance/Threshold Fields for precise gradation
                fields_to_combine = []
                for ctag, size_val in curve_sizes.items():
                    tag_int = int(ctag)
                    if tag_int in all_curves:
                        f_curve_dist = gmsh.model.mesh.field.add("Distance")
                        gmsh.model.mesh.field.setNumbers(f_curve_dist, "CurvesList", [tag_int])
                        gmsh.model.mesh.field.setNumber(f_curve_dist, "Sampling", 50)

                        f_curve_thresh = gmsh.model.mesh.field.add("Threshold")
                        gmsh.model.mesh.field.setNumber(f_curve_thresh, "InField", f_curve_dist)
                        gmsh.model.mesh.field.setNumber(f_curve_thresh, "SizeMin", float(size_val))
                        gmsh.model.mesh.field.setNumber(f_curve_thresh, "SizeMax", farfield_lc)
                        gmsh.model.mesh.field.setNumber(f_curve_thresh, "DistMin", float(size_val) * 2.0)
                        gmsh.model.mesh.field.setNumber(f_curve_thresh, "DistMax", max_extent * 0.5)
                        fields_to_combine.append(f_curve_thresh)

                gmsh.option.setNumber("Mesh.MeshSizeMin", min(default_lc, first_layer_height if enable_bl else default_lc))
                gmsh.option.setNumber("Mesh.MeshSizeMax", max(default_lc, farfield_lc))

                # Boundary Layer / Inflation Field
                wall_tags = bl_wall_curves if bl_wall_curves is not None else boundary_groups.get("walls", [])

                if enable_bl and wall_tags:
                    f_bl = gmsh.model.mesh.field.add("BoundaryLayer")
                    gmsh.model.mesh.field.setNumbers(f_bl, "CurvesList", [int(w) for w in wall_tags])
                    gmsh.model.mesh.field.setNumber(f_bl, "Size", first_layer_height)
                    gmsh.model.mesh.field.setNumber(f_bl, "Ratio", growth_rate)
                    
                    total_bl_thickness = self.calculate_bl_thickness(first_layer_height, growth_rate, bl_layers)
                    gmsh.model.mesh.field.setNumber(f_bl, "Thickness", total_bl_thickness)
                    gmsh.model.mesh.field.setNumber(f_bl, "IntersectMetrics", 1)
                    if recombine_quads:
                        gmsh.model.mesh.field.setNumber(f_bl, "Quads", 1)
                    fields_to_combine.append(f_bl)

                # Background Wall Distance/Threshold
                if wall_tags:
                    f_dist = gmsh.model.mesh.field.add("Distance")
                    gmsh.model.mesh.field.setNumbers(f_dist, "CurvesList", [int(w) for w in wall_tags])
                    gmsh.model.mesh.field.setNumber(f_dist, "Sampling", 100)

                    f_thresh = gmsh.model.mesh.field.add("Threshold")
                    gmsh.model.mesh.field.setNumber(f_thresh, "InField", f_dist)
                    gmsh.model.mesh.field.setNumber(f_thresh, "SizeMin", default_lc)
                    gmsh.model.mesh.field.setNumber(f_thresh, "SizeMax", farfield_lc)
                    gmsh.model.mesh.field.setNumber(f_thresh, "DistMin", 0.05)
                    gmsh.model.mesh.field.setNumber(f_thresh, "DistMax", max_extent * 0.8)
                    fields_to_combine.append(f_thresh)

                # Wake box refinement
                if wake_refine:
                    wb = wake_box or {
                        "XMin": 1.0, "XMax": 4.0,
                        "YMin": -0.25, "YMax": 0.25,
                        "ZMin": -0.5, "ZMax": 0.5,
                        "VIn": default_lc * 1.5,
                        "VOut": farfield_lc,
                        "Thickness": 0.2
                    }
                    f_box = gmsh.model.mesh.field.add("Box")
                    gmsh.model.mesh.field.setNumber(f_box, "XMin", wb["XMin"])
                    gmsh.model.mesh.field.setNumber(f_box, "XMax", wb["XMax"])
                    gmsh.model.mesh.field.setNumber(f_box, "YMin", wb["YMin"])
                    gmsh.model.mesh.field.setNumber(f_box, "YMax", wb["YMax"])
                    gmsh.model.mesh.field.setNumber(f_box, "ZMin", wb.get("ZMin", -0.5))
                    gmsh.model.mesh.field.setNumber(f_box, "ZMax", wb.get("ZMax", 0.5))
                    gmsh.model.mesh.field.setNumber(f_box, "VIn", wb["VIn"])
                    gmsh.model.mesh.field.setNumber(f_box, "VOut", wb["VOut"])
                    gmsh.model.mesh.field.setNumber(f_box, "Thickness", wb.get("Thickness", 0.2))
                    fields_to_combine.append(f_box)

                # Combine sizing fields
                if len(fields_to_combine) > 1:
                    f_min = gmsh.model.mesh.field.add("Min")
                    gmsh.model.mesh.field.setNumbers(f_min, "FieldsList", fields_to_combine)
                    gmsh.model.mesh.field.setAsBackgroundMesh(f_min)
                elif len(fields_to_combine) == 1:
                    gmsh.model.mesh.field.setAsBackgroundMesh(fields_to_combine[0])

                # Physical Groups
                for b_type, tags in boundary_groups.items():
                    if tags:
                        gmsh.model.addPhysicalGroup(1, tags, name=b_type)

                if domain_surfaces:
                    gmsh.model.addPhysicalGroup(2, domain_surfaces, name="fluid")

                if recombine_quads:
                    for s in domain_surfaces:
                        gmsh.model.mesh.setRecombine(2, s)

                # Generate 2D Mesh
                gmsh.model.mesh.generate(2)

                node_tags, node_coords, _ = gmsh.model.mesh.getNodes()
                nodes_dict = {}
                nodes_list = []
                for i in range(len(node_tags)):
                    nid = int(node_tags[i])
                    nx = float(node_coords[3*i])
                    ny = float(node_coords[3*i+1])
                    nodes_dict[nid] = (nx, ny)
                    nodes_list.append({"id": nid, "x": nx, "y": ny})

                elem_types, elem_tags_list, elem_node_tags_list = gmsh.model.mesh.getElements(dim=2)
                triangles = []
                quads = []
                tri_qualities = []
                tri_aspect_ratios = []
                quad_qualities = []
                quad_aspect_ratios = []

                all_aspect_ratios = []
                all_ortho_qualities = []

                for etype, etags, enodes in zip(elem_types, elem_tags_list, elem_node_tags_list):
                    if etype == 2: # Triangle (3 nodes)
                        num_elem = len(etags)
                        for e in range(num_elem):
                            n1 = int(enodes[3*e])
                            n2 = int(enodes[3*e+1])
                            n3 = int(enodes[3*e+2])
                            triangles.append([n1, n2, n3])
                            
                            p1 = np.array(nodes_dict[n1])
                            p2 = np.array(nodes_dict[n2])
                            p3 = np.array(nodes_dict[n3])
                            a = np.linalg.norm(p2 - p1)
                            b = np.linalg.norm(p3 - p2)
                            c = np.linalg.norm(p1 - p3)
                            s = (a + b + c) / 2.0
                            area = max(1e-14, math.sqrt(max(0.0, s * (s - a) * (s - b) * (s - c))))
                            r_in = 2.0 * area / max(1e-14, (a + b + c))
                            r_out = (a * b * c) / max(1e-14, 4.0 * area)
                            ar = float(r_out / max(1e-14, 2.0 * r_in))
                            ortho = float(min(1.0, max(0.0, 2.0 * r_in / max(1e-14, r_out))))

                            tri_aspect_ratios.append(round(ar, 3))
                            tri_qualities.append(round(ortho, 3))
                            all_aspect_ratios.append(ar)
                            all_ortho_qualities.append(ortho)

                    elif etype == 3: # Quad (4 nodes)
                        num_elem = len(etags)
                        for e in range(num_elem):
                            n1 = int(enodes[4*e])
                            n2 = int(enodes[4*e+1])
                            n3 = int(enodes[4*e+2])
                            n4 = int(enodes[4*e+3])
                            quads.append([n1, n2, n3, n4])

                            p1 = np.array(nodes_dict[n1])
                            p2 = np.array(nodes_dict[n2])
                            p3 = np.array(nodes_dict[n3])
                            p4 = np.array(nodes_dict[n4])
                            e1 = np.linalg.norm(p2 - p1)
                            e2 = np.linalg.norm(p3 - p2)
                            e3 = np.linalg.norm(p4 - p3)
                            e4 = np.linalg.norm(p1 - p4)
                            max_edge = max(e1, e2, e3, e4)
                            min_edge = max(1e-14, min(e1, e2, e3, e4))
                            ar = float(max_edge / min_edge)
                            ortho = float(min(1.0, max(0.0, 1.0 / ar)))

                            quad_aspect_ratios.append(round(ar, 3))
                            quad_qualities.append(round(ortho, 3))
                            all_aspect_ratios.append(ar)
                            all_ortho_qualities.append(ortho)

                stats = {
                    "total_nodes": len(nodes_list),
                    "total_elements": len(triangles) + len(quads),
                    "num_triangles": len(triangles),
                    "num_quads": len(quads),
                    "aspect_ratio": {
                        "min": float(np.min(all_aspect_ratios)) if all_aspect_ratios else 1.0,
                        "max": float(np.max(all_aspect_ratios)) if all_aspect_ratios else 1.0,
                        "avg": float(np.mean(all_aspect_ratios)) if all_aspect_ratios else 1.0,
                    },
                    "orthogonal_quality": {
                        "min": float(np.min(all_ortho_qualities)) if all_ortho_qualities else 1.0,
                        "max": float(np.max(all_ortho_qualities)) if all_ortho_qualities else 1.0,
                        "avg": float(np.mean(all_ortho_qualities)) if all_ortho_qualities else 1.0,
                    }
                }

                # Solver Export
                exported_file = None
                if export_format and export_path:
                    fmt = export_format.lower()
                    if fmt == "openfoam":
                        ext = gmsh.model.occ.extrude([(2, s) for s in domain_surfaces], 0, 0, 0.1, numElements=[1], recombine=True)
                        gmsh.model.occ.synchronize()
                        vol_tags = [item[1] for item in ext if item[0] == 3]
                        surf_tags = [item[1] for item in ext if item[0] == 2]

                        front_back = list(domain_surfaces)
                        side_walls = []
                        for s in surf_tags:
                            bb = gmsh.model.getBoundingBox(2, s)
                            if abs(bb[2] - 0.1) < 1e-4 and abs(bb[5] - 0.1) < 1e-4:
                                front_back.append(s)
                            else:
                                side_walls.append(s)

                        gmsh.model.addPhysicalGroup(2, front_back, name="frontAndBack")
                        gmsh.model.addPhysicalGroup(2, side_walls, name="walls_and_farfield")
                        if vol_tags:
                            gmsh.model.addPhysicalGroup(3, vol_tags, name="internalField")

                        gmsh.option.setNumber("Mesh.MshFileVersion", 2.2)
                        gmsh.model.mesh.generate(3)
                        gmsh.write(export_path)
                        exported_file = export_path

                    elif fmt == "msh2":
                        gmsh.option.setNumber("Mesh.MshFileVersion", 2.2)
                        gmsh.write(export_path)
                        exported_file = export_path

                    elif fmt == "msh4":
                        gmsh.option.setNumber("Mesh.MshFileVersion", 4.1)
                        gmsh.write(export_path)
                        exported_file = export_path

                    elif fmt in ["su2", "cgns"]:
                        gmsh.write(export_path)
                        exported_file = export_path

                return {
                    "success": True,
                    "stats": stats,
                    "boundaries": boundaries_info,
                    "nodes": nodes_list,
                    "triangles": triangles,
                    "quads": quads,
                    "tri_qualities": tri_qualities,
                    "tri_aspect_ratios": tri_aspect_ratios,
                    "quad_qualities": quad_qualities,
                    "quad_aspect_ratios": quad_aspect_ratios,
                    "exported_file": exported_file
                }
            finally:
                gmsh.finalize()

    def generate_airfoil_mesh(self, airfoil_coords, **kwargs):
        return self.generate_cad_mesh(airfoil_coords=airfoil_coords, **kwargs)
