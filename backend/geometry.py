import math
import numpy as np
from typing import List, Tuple, Dict, Any

def calculate_y_plus(
    velocity: float = 30.0,      # m/s
    chord: float = 1.0,          # m
    density: float = 1.225,      # kg/m^3 (air at sea level)
    viscosity: float = 1.789e-5, # kg/(m*s) (dynamic viscosity)
    target_y_plus: float = 1.0   # desired y+ (e.g. 1.0 for SST k-omega, 30 for wall functions)
) -> Dict[str, float]:
    """
    Computes first layer cell height (y1) and Reynolds number based on flat plate boundary layer theory.
    """
    re = (density * velocity * chord) / max(1e-12, viscosity)
    # Schlichting skin friction coefficient for turbulent flat plate
    cf = 0.058 / (max(1.0, re) ** 0.2)
    # Wall shear stress
    tau_w = 0.5 * cf * density * (velocity ** 2)
    # Friction velocity
    u_tau = math.sqrt(max(1e-12, tau_w / density))
    # First layer height: y1 = (y+ * mu) / (rho * u_tau)
    y1 = (target_y_plus * viscosity) / (density * u_tau)

    return {
        "reynolds_number": float(re),
        "skin_friction_coeff": float(cf),
        "friction_velocity": float(u_tau),
        "first_layer_height": float(y1),
        "target_y_plus": float(target_y_plus)
    }

def generate_naca4(code: str = "0012", num_points: int = 100, chord: float = 1.0) -> List[Tuple[float, float]]:
    """
    Generate coordinates for a 4-digit NACA airfoil with cosine spacing.
    """
    if len(code) != 4 or not code.isdigit():
        code = "0012"
        
    m = int(code[0]) / 100.0
    p = int(code[1]) / 10.0
    t = int(code[2:]) / 100.0

    beta = np.linspace(0, np.pi, num_points)
    x = 0.5 * (1.0 - np.cos(beta)) * chord

    yt = 5.0 * t * chord * (
        0.2969 * np.sqrt(x / chord + 1e-12)
        - 0.1260 * (x / chord)
        - 0.3516 * (x / chord)**2
        + 0.2843 * (x / chord)**3
        - 0.1036 * (x / chord)**4
    )

    yc = np.zeros_like(x)
    dyc_dx = np.zeros_like(x)

    if p > 0:
        for i, xi in enumerate(x):
            xc = xi / chord
            if xc <= p:
                yc[i] = m * (chord / (p**2)) * (2 * p * xc - xc**2)
                dyc_dx[i] = (2 * m / (p**2)) * (p - xc)
            else:
                yc[i] = m * (chord / ((1 - p)**2)) * ((1 - 2 * p) + 2 * p * xc - xc**2)
                dyc_dx[i] = (2 * m / ((1 - p)**2)) * (p - xc)
    
    theta = np.arctan(dyc_dx)

    xu = x - yt * np.sin(theta)
    yu = yc + yt * np.cos(theta)

    xl = x + yt * np.sin(theta)
    yl = yc - yt * np.cos(theta)

    coords = []
    for i in range(num_points - 1, -1, -1):
        coords.append((float(xu[i]), float(yu[i])))
    for i in range(1, num_points):
        coords.append((float(xl[i]), float(yl[i])))

    return coords
