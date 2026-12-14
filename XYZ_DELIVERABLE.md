# XYZ Deliverable — AeroMesh 2D Pro

- **Project Title:** AeroMesh 2D Pro — Automated 2D CAD & CFD Meshing Engine
- **Category:** CFD
- **Verified Links:**
  - GitHub: Not yet pushed (local `d:\automated meshing`)
  - Live Netlify URL: None
- **Verified Tech Stack:** Python 3.12, FastAPI, Gmsh, Pydantic, React 19, TypeScript, Vite 8, Tailwind CSS, pytest
- **Hard Verified Metrics:**
  - Backend `pytest` suite: `5 passed in 0.77s` (Gmsh Blossom quad recombination: `78 quads`, `0 triangles`, `0 invalid quads`, avg quality `0.810385`, min quality `0.504384`)
  - Frontend `tsc -b && vite build`: `0` errors, `2122` modules transformed in `2.23s` (`dist/assets/index-HItZ3sKi.js` `261.55 kB`)
- **Google XYZ Resume Bullets:**
  - **Option A (Aerospace/Core Focus):** Automated 2D CFD quad meshing and NACA $y^+$ sizing in Python/Gmsh, achieving 0.810 avg quad quality across 5/5 tests.
  - **Option B (Software/Systems Focus):** Built a FastAPI + React/Vite 2D CAD-to-mesh pipeline supporting `.step`/`.igs` uploads, passing 5/5 backend tests and clean Vite build.
- **Portfolio Card Summary (sohamsans.in):**
  Automated 2D CAD-to-CFD meshing platform combining parametric NACA 4-digit airfoil generation, boundary-layer $y^+$ estimation, and Gmsh Blossom quad recombination. Supports `.step` and `.igs` geometry uploads through a FastAPI backend and React/TypeScript web interface.
  - Badges: `Gmsh Quad Mesh` · `FastAPI + React` · `y+ Calculator`
- **NDA / Accuracy Flags:**
  - Local project without a remote GitHub repo yet; recommended to initialize git and push to `sohamsans/aeromesh-2d-pro`.

## Simulation Results

![AeroMesh 2D Pro Element Quality & Aspect Ratio](docs/plots/aeromesh_quality_stats.png)

