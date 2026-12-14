---
name: aeromesh-frontend-cad
description: Engineering standards for the AeroMesh 2D React + Canvas/SVG CAD viewer, interactive boundary tagging, mesh quality inspection, and solver exports.
---

# AeroMesh 2D Frontend CAD & Mesh Engineering Rules

1. **Precision 2D Engineering Viewport:**
   - Canvas/SVG coordinates must support pan, zoom (mouse wheel with focal point preservation), and reset-view.
   - Distinct, accessible color-coding for boundary types:
     - Inlet: `#3B82F6` (Blue)
     - Outlet: `#EF4444` (Red)
     - Walls / Airfoil: `#10B981` (Emerald green)
     - Farfield / Symmetry: `#F59E0B` (Amber) / `#8B5CF6` (Purple)
   - Hover highlights and click-to-assign boundary condition panels.

2. **Mesh Quality Distribution & Metric Visualizer:**
   - Display key mesh statistics: Element count (Triangles vs. Quads), Min/Max/Avg Aspect Ratio, Min Orthogonal Quality / Skewness.
   - Highlight inverted or low-quality cells (< 0.2 orthogonal quality) with clear warnings.

3. **CFD Setup Validation:**
   - Pre-mesh checks: Ensure closed bounding contours, at least one inlet and outlet (or farfield), and valid boundary layer first-cell height ($y^+$ sizing).
   - Export format selector supporting OpenFOAM (extrusive 1-cell 2.5D), Gmsh MSH2/MSH4, and SU2 formats.
