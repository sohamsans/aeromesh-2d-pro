---
name: gmsh-cfd-engine
description: Enforces best practices for Gmsh Python API 2D CFD meshing, OpenCASCADE geometry synchronization, boundary layer inflation, and solver exports.
---

# Gmsh 2D CFD Engine Rules

1. **Thread-Safe Kernel Lifecycle:**
   - The Gmsh C++ kernel is global and NOT thread-safe. Always acquire a global `threading.Lock()` around any Gmsh session.
   - Always call `gmsh.initialize()` at the start of a locked block and wrap all operations in `try ... finally: gmsh.finalize()` so failed meshes never leave the kernel hung.
   - Set `gmsh.option.setNumber("General.Terminal", 1)` for clean server logs.

2. **OpenCASCADE (OCC) Synchronization:**
   - Immediately after `gmsh.model.occ.importShapes(...)`, boolean cuts, or `gmsh.model.occ.extrude(...)`, always call `gmsh.model.occ.synchronize()` before querying entity tags, lengths, or boundary boxes.

3. **Boundary Extraction & Discretization:**
   - Extract domain boundaries using `gmsh.model.getBoundary(surfaces, oriented=False, combined=True)` so shared internal edges between adjacent surfaces are ignored.
   - Discretize each 1D curve (`dim=1`) into 30 evenly spaced parametric points using `gmsh.model.getParametrizationBounds(1, tag)` and `gmsh.model.getValue(1, tag, [t])` so curved airfoils and splines render smoothly in the 2D web viewport.

4. **Boundary Layer (Inflation) Math & Stability:**
   - Group all user-tagged `"walls"` curve tags into a single `BoundaryLayer` field.
   - Compute total boundary layer thickness explicitly using the geometric progression formula:
     - If `abs(growth_rate - 1.0) < 1e-6`: `thickness = first_layer * num_layers`
     - Else: `thickness = first_layer * ((growth_rate**num_layers - 1.0) / (growth_rate - 1.0))`
   - Always set `IntersectMetrics = 1` and `Quads = 1` (when recombining quads) to prevent cell self-intersection at sharp airfoil trailing edges.
   - If a Wake Refinement `Box` field is also active, combine the `BoundaryLayer` field and `Box` field using a `Min` field (`gmsh.model.mesh.field.add("Min")`) and pass that `Min` field to `setAsBackgroundMesh()`.

5. **Solver Export Compatibility:**
   - **`openfoam`:** Extrude all 2D surfaces (`dim=2`) along `+Z` by `0.1` units using `gmsh.model.occ.extrude(surfaces, 0, 0, 0.1, numElements=[1], recombine=True)`. Synchronize OCC, group the top (`z=0.1`) and bottom (`z=0`) surfaces into a Physical Surface named `"frontAndBack"`, group the extruded side wall surfaces according to their original 1D curve names (`"inlet"`, `"outlet"`, `"walls"`, `"farfield"`, `"symmetry"`), group the 3D volume into Physical Volume `"internalField"`, set `Mesh.MshFileVersion = 2.2`, and write `.msh`.
   - **`msh2`:** Set `Mesh.MshFileVersion = 2.2` and write `.msh`.
   - **`msh4`:** Set `Mesh.MshFileVersion = 4.1` and write `.msh`.
   - **`su2` / `cgns`:** Write directly with `.su2` or `.cgns` extension.
