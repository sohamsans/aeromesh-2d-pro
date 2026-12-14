import pytest
import os
import tempfile
from backend.geometry import generate_naca4, calculate_y_plus
from backend.engine import MeshEngine

def test_y_plus_calculation():
    # Air at 30 m/s over 1 m chord, y+=1
    res = calculate_y_plus(velocity=30.0, chord=1.0, target_y_plus=1.0)
    assert res["reynolds_number"] > 1e6
    assert res["first_layer_height"] > 0
    # For Re ~ 2e6, y1 is typically on the order of 1e-5 to 1e-4 meters
    assert 1e-6 < res["first_layer_height"] < 1e-3

def test_naca4_generation():
    coords = generate_naca4("0012", num_points=50, chord=1.0)
    assert len(coords) > 50
    x_coords = [c[0] for c in coords]
    y_coords = [c[1] for c in coords]
    assert min(x_coords) <= 0.01
    assert max(x_coords) >= 0.99
    assert max(y_coords) > 0.05 and max(y_coords) < 0.07

def test_bl_thickness_math():
    first_layer = 0.001
    growth_rate = 1.2
    layers = 10
    engine = MeshEngine()
    thick = engine.calculate_bl_thickness(first_layer, growth_rate, layers)
    expected = first_layer * ((growth_rate**layers - 1.0) / (growth_rate - 1.0))
    assert abs(thick - expected) < 1e-9

def test_airfoil_mesh_generation_with_qualities():
    coords = generate_naca4("0012", num_points=40, chord=1.0)
    engine = MeshEngine()
    res = engine.generate_airfoil_mesh(
        airfoil_coords=coords,
        domain_radius=5.0,
        farfield_lc=0.8,
        default_lc=0.08,
        enable_bl=True,
        first_layer_height=0.005,
        growth_rate=1.2,
        bl_layers=6,
        wake_refine=True,
        recombine_quads=False
    )
    assert res["success"] is True
    assert res["stats"]["total_nodes"] > 50
    assert len(res["tri_qualities"]) == res["stats"]["num_triangles"]
    assert len(res["tri_aspect_ratios"]) == res["stats"]["num_triangles"]

def test_iges_cad_mesh_generation():
    engine = MeshEngine()
    iges_file = "test_sample.igs"
    assert os.path.exists(iges_file)

    inspect_res = engine.parse_cad_boundaries(iges_file)
    assert inspect_res["success"] is True
    assert inspect_res["num_surfaces"] >= 1
    assert len(inspect_res["boundaries"]) == 4

    res = engine.generate_cad_mesh(
        cad_file_path=iges_file,
        default_lc=0.1,
        enable_bl=False,
        recombine_quads=True
    )
    assert res["success"] is True
    assert res["stats"]["total_elements"] > 0
    assert len(res["quad_qualities"]) == res["stats"]["num_quads"]
