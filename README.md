# AeroMesh 2D Pro — Automated CAD & 2D CFD Meshing Engine

## Problem Statement
Generating clean, boundary-layer-resolved 2D CFD meshes from parametric airfoils or CAD files (`.step`, `.igs`) typically requires manual pre-processing. **AeroMesh 2D Pro** automates NACA 4-digit airfoil generation, $y^+$ first-layer thickness estimation, and Gmsh quad-dominant meshing via a FastAPI backend and React/TypeScript frontend.

## Technical Architecture & Physics
- **Parametric Geometry (`backend/geometry.py`):** Generates NACA 4-digit airfoil coordinates and computes boundary-layer $y^+$ spacing from freestream velocity and reference chord.
- **Meshing Engine (`backend/engine.py`):** Uses Gmsh Frontal-Delaunay + Blossom quad recombination to produce high-quality 2D quad meshes from uploaded `.step`/`.igs` or generated airfoils.
- **Web UI (`frontend/`):** React 19 + TypeScript + Vite + Tailwind CSS interface for geometry upload, $y^+$ calculation, and mesh export.

## Exact Tech Stack
- **Backend:** Python 3.12, FastAPI, Pydantic, Gmsh, pytest
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS, Lucide React

## Setup & Run
```bash
# Backend
uvicorn backend.main:app --reload

# Frontend
cd frontend && npm install && npm run build

# Tests
python -m pytest -q
```

## Screenshots / Plots
- *Placeholder:* `docs/plots/aeromesh_quad_preview.png`

## Simulation Results

![AeroMesh 2D Pro Element Quality & Aspect Ratio](docs/plots/aeromesh_quality_stats.png)

