import React, { useRef, useEffect, useState, useCallback } from 'react';
import { 
  Play, Download, Layers, ShieldCheck, Activity, RotateCcw, 
  ZoomIn, ZoomOut, Box, RefreshCw, AlertTriangle, Cpu, Upload,
  FileCode, Sliders, Calculator, Eye, Sparkles, Check
} from 'lucide-react';
import { distToPolyline, getOrthoQualityColor, getAspectRatioColor } from './canvasUtils';

interface MeshNode {
  id: number;
  x: number;
  y: number;
}

interface BoundaryCurve {
  tag: number;
  type: string;
  points: number[][];
  length?: number;
  midpoint?: number[];
}

interface MeshStats {
  total_nodes: number;
  total_elements: number;
  num_triangles: number;
  num_quads: number;
  aspect_ratio: { min: number; max: number; avg: number };
  orthogonal_quality: { min: number; max: number; avg: number };
}

interface MeshResult {
  success: boolean;
  stats: MeshStats;
  boundaries: BoundaryCurve[];
  nodes: MeshNode[];
  triangles: number[][];
  quads: number[][];
  tri_qualities?: number[];
  tri_aspect_ratios?: number[];
  quad_qualities?: number[];
  quad_aspect_ratios?: number[];
  exported_file?: string;
}

export const App: React.FC = () => {
  // CAD / Mode Selection
  const [mode, setMode] = useState<'cad' | 'naca'>('cad');
  const [cadToken, setCadToken] = useState<string | null>(null);
  const [cadFileName, setCadFileName] = useState<string | null>(null);
  const [cadBBox, setCadBBox] = useState<any>(null);
  const [cadBoundaries, setCadBoundaries] = useState<BoundaryCurve[]>([]);
  const [createEnclosure, setCreateEnclosure] = useState(false);
  const [cadScale, setCadScale] = useState<number>(0.001); // Default to 0.001 (mm -> m)
  const [selectedUnit, setSelectedUnit] = useState<'mm' | 'm' | 'in'>('mm');

  // Per-Curve Boundary Condition & Size assignments
  const [selectedCurveTag, setSelectedCurveTag] = useState<number | null>(null);
  const [curveBoundaryTypes, setCurveBoundaryTypes] = useState<Record<number, string>>({});
  const [curveSizes, setCurveSizes] = useState<Record<number, number>>({});
  const [hoveredCurveTag, setHoveredCurveTag] = useState<number | null>(null);

  // NACA parameters
  const [airfoilCode, setAirfoilCode] = useState('0012');

  // Mesh Sizing & Parameter controls
  const [domainRadius, setDomainRadius] = useState(12.0);
  const [defaultLc, setDefaultLc] = useState(0.04);
  const [farfieldLc, setFarfieldLc] = useState(0.8);
  const [enableBL, setEnableBL] = useState(true);
  const [firstLayerHeight, setFirstLayerHeight] = useState(0.001);
  const [growthRate, setGrowthRate] = useState(1.2);
  const [blLayers, setBlLayers] = useState(12);
  const [wakeRefine, setWakeRefine] = useState(false);
  const [recombineQuads, setRecombineQuads] = useState(false);
  const [exportFormat, setExportFormat] = useState('openfoam');

  // Visualization Heatmap Mode
  const [visMode, setVisMode] = useState<'wireframe' | 'ortho' | 'aspect'>('wireframe');
  const [autoAdjust, setAutoAdjust] = useState(true);

  // y+ Calculator Modal / State
  const [showYPlusModal, setShowYPlusModal] = useState(false);
  const [yPlusVelocity, setYPlusVelocity] = useState(30.0);
  const [yPlusChord, setYPlusChord] = useState(1.0);
  const [targetYPlus, setTargetYPlus] = useState(1.0);
  const [calculatedYPlusData, setCalculatedYPlusData] = useState<any>(null);

  // Meshing & UI state
  const [loading, setLoading] = useState(false);
  const [meshData, setMeshData] = useState<MeshResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Viewport transform
  const [zoom, setZoom] = useState(240);
  const [pan, setPan] = useState({ x: 450, y: 380 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const debounceTimerRef = useRef<any>(null);

  // Core mesh execution
  const executeMeshGeneration = useCallback(async (
    token: string | null = cadToken,
    types: Record<number, string> = curveBoundaryTypes,
    sizes: Record<number, number> = curveSizes,
    currentDefaultLc: number = defaultLc,
    currentFirstLayer: number = firstLayerHeight,
    currentGrowth: number = growthRate,
    currentLayers: number = blLayers,
    currentQuads: boolean = recombineQuads,
    currentScale: number = cadScale
  ) => {
    setLoading(true);
    setErrorMsg(null);

    const wallCurveTags = Object.entries(types)
      .filter(([_, type]) => type === 'walls')
      .map(([tag]) => parseInt(tag));

    try {
      const res = await fetch('http://localhost:8000/api/mesh/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cad_file_token: mode === 'cad' ? token : null,
          scale_factor: mode === 'cad' ? currentScale : 1.0,
          create_enclosure: createEnclosure,
          airfoil_code: airfoilCode,
          domain_radius: domainRadius,
          farfield_lc: farfieldLc,
          default_lc: currentDefaultLc,
          curve_sizes: sizes,
          curve_boundary_types: types,
          enable_bl: enableBL,
          bl_wall_curves: wallCurveTags.length > 0 ? wallCurveTags : undefined,
          first_layer_height: currentFirstLayer,
          growth_rate: currentGrowth,
          bl_layers: currentLayers,
          wake_refine: wakeRefine,
          recombine_quads: currentQuads,
          export_format: exportFormat,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Mesh generation failed');
      }

      const data = await res.json();
      setMeshData(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error communicating with meshing engine');
    } finally {
      setLoading(false);
    }
  }, [
    cadToken, curveBoundaryTypes, curveSizes, defaultLc, firstLayerHeight, 
    growthRate, blLayers, recombineQuads, cadScale, mode, createEnclosure, 
    airfoilCode, domainRadius, farfieldLc, enableBL, wakeRefine, exportFormat
  ]);

  // Initial load
  useEffect(() => {
    executeMeshGeneration();
  }, [mode]);

  // Debounced Auto-Adjust upon parameter change
  const scheduleAutoAdjust = () => {
    if (!autoAdjust) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      executeMeshGeneration();
    }, 700);
  };

  // Upload IGES / STEP File
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    setErrorMsg(null);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('scale_factor', cadScale.toString());

    try {
      const res = await fetch('http://localhost:8000/api/cad/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Failed to upload CAD file');
      }

      const data = await res.json();
      setCadToken(data.token);
      setCadFileName(data.filename);
      setCadBBox(data.bbox);
      setCadBoundaries(data.boundaries);
      setMode('cad');

      // Adaptive mesh sizing based on scaled geometry
      const autoLc = data.bbox?.suggested_lc || 0.02;
      const autoFarfield = data.bbox?.suggested_farfield || 0.1;
      const autoFirstLayer = data.bbox?.suggested_first_layer || 0.0005;
      setDefaultLc(autoLc);
      setFarfieldLc(autoFarfield);
      setFirstLayerHeight(autoFirstLayer);

      const initialTypes: Record<number, string> = {};
      const initialSizes: Record<number, number> = {};
      data.boundaries.forEach((b: any) => {
        initialTypes[b.tag] = b.suggested_type || 'walls';
        initialSizes[b.tag] = autoLc;
      });
      setCurveBoundaryTypes(initialTypes);
      setCurveSizes(initialSizes);

      if (data.bbox) {
        const cx = (data.bbox.min_x + data.bbox.max_x) / 2;
        const cy = (data.bbox.min_y + data.bbox.max_y) / 2;
        const span = Math.max(data.bbox.width, data.bbox.height, 0.01);
        const newZoom = 550 / span;
        setZoom(newZoom);
        setPan({ x: 500 - cx * newZoom, y: 400 + cy * newZoom });
      }

      await executeMeshGeneration(
        data.token, 
        initialTypes, 
        initialSizes, 
        autoLc, 
        autoFirstLayer, 
        growthRate, 
        blLayers, 
        recombineQuads,
        cadScale
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'CAD processing failed');
    } finally {
      setLoading(false);
    }
  };

  // Compute y+ and apply to boundary layer height
  const handleCalculateYPlus = async () => {
    try {
      const res = await fetch('http://localhost:8000/api/cfd/yplus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          velocity: yPlusVelocity,
          chord: yPlusChord,
          target_y_plus: targetYPlus,
        }),
      });
      const data = await res.json();
      setCalculatedYPlusData(data);
      setFirstLayerHeight(parseFloat(data.first_layer_height.toFixed(6)));
      scheduleAutoAdjust();
    } catch (e: any) {
      alert('Error calculating y+: ' + e.message);
    }
  };

  const handleDownload = () => {
    if (!meshData?.exported_file) {
      alert('Please run meshing first with an export format selected.');
      return;
    }
    const downloadUrl = `http://localhost:8000/api/mesh/download?file_path=${encodeURIComponent(meshData.exported_file)}&format_name=${exportFormat}`;
    window.open(downloadUrl, '_blank');
  };

  // Convert model coords to screen coords
  const toScreen = useCallback((x: number, y: number) => ({
    x: pan.x + x * zoom,
    y: pan.y - y * zoom,
  }), [pan, zoom]);

  // Canvas drawing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#080c14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle Engineering Grid
    ctx.strokeStyle = '#121824';
    ctx.lineWidth = 1;
    const gridSize = 40;
    for (let x = pan.x % gridSize; x < canvas.width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = pan.y % gridSize; y < canvas.height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Origin crosshair
    ctx.strokeStyle = '#273549';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pan.x - 15, pan.y);
    ctx.lineTo(pan.x + 15, pan.y);
    ctx.moveTo(pan.x, pan.y - 15);
    ctx.lineTo(pan.x, pan.y + 15);
    ctx.stroke();

    // Draw Mesh Elements
    if (meshData && meshData.nodes) {
      const nodeMap = new Map<number, { x: number; y: number }>();
      for (const n of meshData.nodes) {
        nodeMap.set(n.id, toScreen(n.x, n.y));
      }

      // Draw Triangles
      meshData.triangles.forEach((tri, idx) => {
        const p1 = nodeMap.get(tri[0]);
        const p2 = nodeMap.get(tri[1]);
        const p3 = nodeMap.get(tri[2]);
        if (p1 && p2 && p3) {
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.closePath();

          if (visMode === 'ortho' && meshData.tri_qualities) {
            ctx.fillStyle = getOrthoQualityColor(meshData.tri_qualities[idx], 0.65);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
          } else if (visMode === 'aspect' && meshData.tri_aspect_ratios) {
            ctx.fillStyle = getAspectRatioColor(meshData.tri_aspect_ratios[idx], 0.65);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
          } else {
            ctx.fillStyle = 'rgba(14, 165, 233, 0.04)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
          }
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      });

      // Draw Quads
      meshData.quads.forEach((quad, idx) => {
        const p1 = nodeMap.get(quad[0]);
        const p2 = nodeMap.get(quad[1]);
        const p3 = nodeMap.get(quad[2]);
        const p4 = nodeMap.get(quad[3]);
        if (p1 && p2 && p3 && p4) {
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.lineTo(p4.x, p4.y);
          ctx.closePath();

          if (visMode === 'ortho' && meshData.quad_qualities) {
            ctx.fillStyle = getOrthoQualityColor(meshData.quad_qualities[idx], 0.65);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          } else if (visMode === 'aspect' && meshData.quad_aspect_ratios) {
            ctx.fillStyle = getAspectRatioColor(meshData.quad_aspect_ratios[idx], 0.65);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          } else {
            ctx.fillStyle = 'rgba(168, 85, 247, 0.08)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.4)';
          }
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      });
    }

    // Draw Boundaries
    const boundariesToDraw = (meshData?.boundaries && meshData.boundaries.length > 0) 
      ? meshData.boundaries 
      : cadBoundaries;

    boundariesToDraw.forEach((b) => {
      const isSelected = selectedCurveTag === b.tag;
      const isHovered = hoveredCurveTag === b.tag;
      const assignedType = curveBoundaryTypes[b.tag] || b.type || 'walls';

      let strokeColor = '#10B981'; // Emerald for walls
      if (assignedType === 'inlet') strokeColor = '#06B6D4'; // Cyan
      else if (assignedType === 'outlet') strokeColor = '#EF4444'; // Red
      else if (assignedType === 'farfield') strokeColor = '#3B82F6'; // Blue
      else if (assignedType === 'symmetry') strokeColor = '#A855F7'; // Purple

      if (isSelected) {
        strokeColor = '#FBBF24'; // Gold highlight
      } else if (isHovered) {
        strokeColor = '#FFFFFF';
      }

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isSelected ? 4.5 : isHovered ? 3.5 : 2.2;

      ctx.beginPath();
      b.points.forEach((pt, idx) => {
        const sp = toScreen(pt[0], pt[1]);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();

      // Draw curve tag label
      if (b.points.length > 0) {
        const midIdx = Math.floor(b.points.length / 2);
        const mid = toScreen(b.points[midIdx][0], b.points[midIdx][1]);
        ctx.fillStyle = isSelected ? '#FBBF24' : '#94A3B8';
        ctx.font = 'bold 11px monospace';
        ctx.fillText(`C${b.tag}`, mid.x + 5, mid.y - 5);
      }
    });

  }, [meshData, cadBoundaries, zoom, pan, selectedCurveTag, hoveredCurveTag, curveBoundaryTypes, visMode, toScreen]);

  // Direct Spatial Curve Hit Detection (Raycasting)
  const findCurveNearScreenPoint = (sx: number, sy: number): number | null => {
    const active = (meshData?.boundaries && meshData.boundaries.length > 0) 
      ? meshData.boundaries 
      : cadBoundaries;

    let closestTag: number | null = null;
    let minPixDist = 18; // 18px click/hover tolerance

    active.forEach((b) => {
      const screenPts = b.points.map((pt) => toScreen(pt[0], pt[1]));
      const dist = distToPolyline(sx, sy, screenPts);
      if (dist < minPixDist) {
        minPixDist = dist;
        closestTag = b.tag;
      }
    });

    return closestTag;
  };

  // Mouse pan/zoom and direct curve click
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const clickedCurve = findCurveNearScreenPoint(sx, sy);
    if (clickedCurve !== null) {
      setSelectedCurveTag((prev) => (prev === clickedCurve ? null : clickedCurve));
    } else {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (isDragging) {
      setPan({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    } else {
      // Hover detection
      const hovered = findCurveNearScreenPoint(sx, sy);
      setHoveredCurveTag(hovered);
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.85;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    setZoom((prevZoom) => {
      const newZoom = Math.min(Math.max(prevZoom * factor, 5), 10000);
      setPan((prevPan) => ({
        x: mouseX - (mouseX - prevPan.x) * (newZoom / prevZoom),
        y: mouseY - (mouseY - prevPan.y) * (newZoom / prevZoom),
      }));
      return newZoom;
    });
  };

  const resetView = () => {
    setZoom(240);
    setPan({ x: 450, y: 380 });
  };

  const activeBoundaries = (meshData?.boundaries && meshData.boundaries.length > 0) 
    ? meshData.boundaries 
    : cadBoundaries;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 font-sans">
      <input
        ref={fileInputRef}
        type="file"
        accept=".iges,.igs,.step,.stp"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Left Control Panel */}
      <div className="w-96 flex-shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full shadow-2xl z-10">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Cpu className="w-6 h-6 text-sky-400" />
            <div>
              <span className="font-bold tracking-wide text-base text-white block leading-tight">AeroMesh 2D Pro</span>
              <span className="text-[10px] text-slate-400">Adaptive IGES/STEP CFD Studio</span>
            </div>
          </div>
          <div className="flex items-center space-x-1">
            <button
              onClick={() => setAutoAdjust(!autoAdjust)}
              className={`text-[10px] px-2 py-0.5 rounded border transition flex items-center space-x-1 ${
                autoAdjust 
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-700' 
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
              title="Automatically regenerate mesh when parameters are adjusted"
            >
              <Sparkles className="w-3 h-3 mr-0.5" />
              <span>{autoAdjust ? 'Auto-Adjust ON' : 'Manual'}</span>
            </button>
          </div>
        </div>

        {/* Mode Selector */}
        <div className="grid grid-cols-2 p-2 gap-1 bg-slate-950/60 border-b border-slate-800 text-xs">
          <button
            onClick={() => { setMode('cad'); scheduleAutoAdjust(); }}
            className={`py-1.5 px-3 rounded flex items-center justify-center space-x-1.5 font-medium transition ${
              mode === 'cad' ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            <span>CAD (IGES/STEP)</span>
          </button>
          <button
            onClick={() => { setMode('naca'); scheduleAutoAdjust(); }}
            className={`py-1.5 px-3 rounded flex items-center justify-center space-x-1.5 font-medium transition ${
              mode === 'naca' ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>NACA Profile</span>
          </button>
        </div>

        {/* Scrollable controls */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {mode === 'cad' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-sky-400" /> CAD Model
                </label>
              </div>

              {/* Units & Import Scale Selector */}
              <div className="bg-slate-950 p-2.5 rounded border border-slate-800 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-medium">CAD Native Unit:</span>
                  <div className="flex space-x-1 bg-slate-900 p-0.5 rounded border border-slate-700">
                    <button
                      onClick={() => {
                        setSelectedUnit('mm');
                        setCadScale(0.001);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        selectedUnit === 'mm' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                      title="Convert mm -> meters (x0.001)"
                    >
                      mm
                    </button>
                    <button
                      onClick={() => {
                        setSelectedUnit('m');
                        setCadScale(1.0);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        selectedUnit === 'm' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                      title="Keep 1:1 scale"
                    >
                      m
                    </button>
                    <button
                      onClick={() => {
                        setSelectedUnit('in');
                        setCadScale(0.0254);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        selectedUnit === 'in' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                      title="Convert inches -> meters (x0.0254)"
                    >
                      in
                    </button>
                  </div>
                </div>
                <div className="flex justify-between items-center text-[11px] text-slate-400">
                  <span>Applied Scale Factor:</span>
                  <span className="font-mono text-sky-400 font-bold">× {cadScale}</span>
                </div>
              </div>
              
              <div 
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-sky-500 bg-slate-800/40 hover:bg-slate-800/70 p-3 rounded-lg cursor-pointer text-center transition space-y-1"
              >
                <FileCode className="w-5 h-5 text-sky-400 mx-auto" />
                <div className="font-medium text-slate-200 text-xs">
                  {cadFileName ? cadFileName : 'Click to Upload .IGES or .STEP'}
                </div>
                <div className="text-[10px] text-slate-400">
                  {selectedUnit === 'mm' ? 'Auto-scales mm to meters for fast CFD meshing' : 'Loads CAD geometry'}
                </div>
              </div>

              {cadFileName && (
                <div className="bg-slate-950/80 p-2.5 rounded border border-slate-800 space-y-1.5 text-[11px]">
                  <div className="flex justify-between text-slate-400">
                    <span>Curves Extracted:</span>
                    <span className="font-mono text-sky-400 font-bold">{cadBoundaries.length}</span>
                  </div>
                  {cadBBox && (
                    <div className="flex justify-between text-slate-400">
                      <span>Scaled Dimensions:</span>
                      <span className="font-mono text-slate-300">
                        {cadBBox.width.toFixed(3)} × {cadBBox.height.toFixed(3)} m
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                    <span className="text-slate-400">Generate Farfield Domain</span>
                    <input
                      type="checkbox"
                      checked={createEnclosure}
                      onChange={(e) => {
                        setCreateEnclosure(e.target.checked);
                        scheduleAutoAdjust();
                      }}
                      className="accent-sky-400 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label className="font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Box className="w-4 h-4 text-sky-400" /> NACA Profile
              </label>
              <div className="flex items-center space-x-2">
                <span className="text-slate-400">NACA</span>
                <input
                  type="text"
                  value={airfoilCode}
                  onChange={(e) => {
                    setAirfoilCode(e.target.value);
                    if (e.target.value.length === 4) scheduleAutoAdjust();
                  }}
                  maxLength={4}
                  className="w-20 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-center font-mono text-sm focus:border-sky-500 focus:outline-none"
                />
                <span className="text-[11px] text-slate-400">Chord = 1.0 m</span>
              </div>
            </div>
          )}

          {/* Sizing & Boundary Condition Sizing Editor */}
          {activeBoundaries.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-amber-400" /> Boundary Conditions & Sizing
                </label>
                <span className="text-[10px] text-slate-400">Click curve on canvas to edit</span>
              </div>

              {/* Selected Curve Editor */}
              {selectedCurveTag !== null ? (
                <div className="bg-slate-950 p-2.5 rounded border border-amber-500/70 space-y-2 shadow-inner">
                  <div className="flex justify-between items-center text-amber-300 font-semibold">
                    <span className="flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Editing Curve {selectedCurveTag}
                    </span>
                    <button 
                      onClick={() => setSelectedCurveTag(null)} 
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Done
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-0.5">BC Type:</span>
                      <select
                        value={curveBoundaryTypes[selectedCurveTag] || 'walls'}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCurveBoundaryTypes(prev => ({ ...prev, [selectedCurveTag]: val }));
                          scheduleAutoAdjust();
                        }}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-slate-200 text-xs"
                      >
                        <option value="walls">Wall</option>
                        <option value="inlet">Inlet</option>
                        <option value="outlet">Outlet</option>
                        <option value="farfield">Farfield</option>
                        <option value="symmetry">Symmetry</option>
                      </select>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-0.5">Local lc:</span>
                      <input
                        type="number"
                        step="0.005"
                        value={curveSizes[selectedCurveTag] || defaultLc}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || defaultLc;
                          setCurveSizes(prev => ({ ...prev, [selectedCurveTag]: val }));
                          scheduleAutoAdjust();
                        }}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-slate-200 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-slate-950/60 p-2 rounded border border-slate-800 text-[11px] text-slate-400 text-center">
                  💡 Tip: Click any curve on the canvas (or choose below) to inspect or refine it.
                </div>
              )}

              {/* Curve List Mini-browser */}
              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                {activeBoundaries.map((b) => {
                  const isSelected = selectedCurveTag === b.tag;
                  const currentType = curveBoundaryTypes[b.tag] || b.type || 'walls';
                  const currentSize = curveSizes[b.tag] || defaultLc;

                  return (
                    <div
                      key={b.tag}
                      onClick={() => setSelectedCurveTag(isSelected ? null : b.tag)}
                      onMouseEnter={() => setHoveredCurveTag(b.tag)}
                      onMouseLeave={() => setHoveredCurveTag(null)}
                      className={`px-2 py-1.5 rounded border cursor-pointer transition flex items-center justify-between text-[11px] ${
                        isSelected 
                          ? 'bg-amber-950/40 border-amber-600 text-amber-200' 
                          : 'bg-slate-800/40 hover:bg-slate-800 border-slate-700/60'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <span className="font-mono font-bold">C{b.tag}</span>
                        <span className={`text-[9px] px-1 py-0.2 rounded uppercase font-semibold ${
                          currentType === 'walls' ? 'bg-emerald-950 text-emerald-400 border border-emerald-800' :
                          currentType === 'inlet' ? 'bg-cyan-950 text-cyan-400 border border-cyan-800' :
                          currentType === 'outlet' ? 'bg-red-950 text-red-400 border border-red-800' :
                          'bg-blue-950 text-blue-400 border border-blue-800'
                        }`}>
                          {currentType}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-slate-400">lc: {currentSize}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sizing Parameters */}
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <label className="font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-400" /> Global Mesh Sizing
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-slate-400 block mb-1">Target lc (Wall/Obj)</span>
                <input
                  type="number"
                  step="0.005"
                  value={defaultLc}
                  onChange={(e) => {
                    setDefaultLc(parseFloat(e.target.value) || 0.04);
                    scheduleAutoAdjust();
                  }}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono"
                />
              </div>
              <div>
                <span className="text-slate-400 block mb-1">Farfield lc</span>
                <input
                  type="number"
                  step="0.1"
                  value={farfieldLc}
                  onChange={(e) => {
                    setFarfieldLc(parseFloat(e.target.value) || 0.8);
                    scheduleAutoAdjust();
                  }}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono"
                />
              </div>
            </div>
            {(mode === 'naca' || createEnclosure) && (
              <div>
                <span className="text-slate-400 block mb-1">Domain Radius: {domainRadius}m</span>
                <input
                  type="range"
                  min="2"
                  max="30"
                  value={domainRadius}
                  onChange={(e) => {
                    setDomainRadius(parseFloat(e.target.value));
                    scheduleAutoAdjust();
                  }}
                  className="w-full accent-sky-400"
                />
              </div>
            )}
          </div>

          {/* Boundary Layer Inflation with CFD y+ Calculator */}
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-purple-400" /> Boundary Layer Inflation
              </label>
              <input
                type="checkbox"
                checked={enableBL}
                onChange={(e) => {
                  setEnableBL(e.target.checked);
                  scheduleAutoAdjust();
                }}
                className="accent-sky-400 cursor-pointer"
              />
            </div>
            {enableBL && (
              <div className="space-y-2 bg-slate-950 p-2.5 rounded border border-slate-800/80">
                <div className="flex justify-between items-center">
                  <div className="flex items-center space-x-1">
                    <span className="text-slate-400">1st Cell Height (y1):</span>
                    <button
                      onClick={() => setShowYPlusModal(true)}
                      className="text-sky-400 hover:text-sky-300 text-[10px] flex items-center gap-0.5 underline"
                      title="CFD y+ First-Cell Calculator"
                    >
                      <Calculator className="w-3 h-3" /> y+ Calc
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.0005"
                    value={firstLayerHeight}
                    onChange={(e) => {
                      setFirstLayerHeight(parseFloat(e.target.value) || 0.001);
                      scheduleAutoAdjust();
                    }}
                    className="w-20 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono"
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Growth Rate:</span>
                  <input
                    type="number"
                    step="0.05"
                    value={growthRate}
                    onChange={(e) => {
                      setGrowthRate(parseFloat(e.target.value) || 1.2);
                      scheduleAutoAdjust();
                    }}
                    className="w-20 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono"
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Num Layers:</span>
                  <input
                    type="number"
                    value={blLayers}
                    onChange={(e) => {
                      setBlLayers(parseInt(e.target.value) || 10);
                      scheduleAutoAdjust();
                    }}
                    className="w-20 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Refinements & Recombination */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <label className="font-semibold text-slate-300 uppercase tracking-wider">Refinements</label>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Recombine Quads (All-Quad)</span>
              <input
                type="checkbox"
                checked={recombineQuads}
                onChange={(e) => {
                  setRecombineQuads(e.target.checked);
                  scheduleAutoAdjust();
                }}
                className="accent-sky-400 cursor-pointer"
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Wake Box Refinement</span>
              <input
                type="checkbox"
                checked={wakeRefine}
                onChange={(e) => {
                  setWakeRefine(e.target.checked);
                  scheduleAutoAdjust();
                }}
                className="accent-sky-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Solver Export */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <label className="font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400" /> Solver Export
            </label>
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200 focus:outline-none"
            >
              <option value="openfoam">OpenFOAM (2.5D Extruded MSH 2.2)</option>
              <option value="msh2">Gmsh MSH 2.2 (Legacy)</option>
              <option value="msh4">Gmsh MSH 4.1</option>
              <option value="su2">SU2 CFD (.su2)</option>
            </select>
          </div>
        </div>

        {/* Generate / Status Action */}
        <div className="p-4 border-t border-slate-800 bg-slate-900/90 space-y-2">
          {errorMsg && (
            <div className="text-[11px] text-red-400 bg-red-950/60 p-2 rounded border border-red-900 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          <button
            onClick={() => executeMeshGeneration()}
            disabled={loading}
            className="w-full flex items-center justify-center space-x-2 bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 text-slate-950 font-bold py-2 px-4 rounded shadow-lg transition-all"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{loading ? 'Meshing...' : 'Re-Generate Mesh'}</span>
          </button>
        </div>
      </div>

      {/* Main Viewport & Stats Header */}
      <div className="flex-1 flex flex-col h-full relative">
        {/* Top Floating Mesh Stats Bar & Visualizer Mode Selector */}
        <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between pointer-events-none">
          <div className="flex space-x-3 pointer-events-auto bg-slate-900/85 backdrop-blur border border-slate-800 px-4 py-2 rounded-lg shadow-lg text-xs">
            <div className="border-r border-slate-800 pr-3">
              <span className="text-slate-400 block text-[10px]">TOTAL CELLS</span>
              <span className="font-mono font-bold text-sky-400">{meshData?.stats.total_elements || 0}</span>
            </div>
            <div className="border-r border-slate-800 pr-3">
              <span className="text-slate-400 block text-[10px]">TRI / QUAD</span>
              <span className="font-mono text-slate-200">
                {meshData?.stats.num_triangles || 0} / {meshData?.stats.num_quads || 0}
              </span>
            </div>
            <div className="border-r border-slate-800 pr-3">
              <span className="text-slate-400 block text-[10px]">AVG ASPECT RATIO</span>
              <span className="font-mono text-emerald-400">
                {meshData?.stats.aspect_ratio.avg.toFixed(2) || '1.00'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">MIN ORTHO QUALITY</span>
              <span className={`font-mono font-bold ${
                (meshData?.stats.orthogonal_quality.min || 1) < 0.2 ? 'text-red-400' : 'text-emerald-400'
              }`}>
                {meshData?.stats.orthogonal_quality.min.toFixed(3) || '1.000'}
              </span>
            </div>
          </div>

          {/* Visualization Shader / Heatmap Switcher */}
          <div className="flex space-x-2 pointer-events-auto items-center">
            <div className="flex bg-slate-900/85 backdrop-blur border border-slate-800 p-0.5 rounded-lg text-xs">
              <button
                onClick={() => setVisMode('wireframe')}
                className={`px-2.5 py-1 rounded transition ${
                  visMode === 'wireframe' ? 'bg-sky-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Wireframe
              </button>
              <button
                onClick={() => setVisMode('ortho')}
                className={`px-2.5 py-1 rounded transition flex items-center space-x-1 ${
                  visMode === 'ortho' ? 'bg-emerald-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Ortho Quality</span>
              </button>
              <button
                onClick={() => setVisMode('aspect')}
                className={`px-2.5 py-1 rounded transition flex items-center space-x-1 ${
                  visMode === 'aspect' ? 'bg-purple-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Aspect Ratio</span>
              </button>
            </div>

            <button
              onClick={handleDownload}
              className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-medium px-3 py-1.5 rounded-lg text-xs shadow-lg transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export {exportFormat.toUpperCase()}</span>
            </button>
          </div>
        </div>

        {/* 2D Canvas Viewport */}
        <div className="flex-1 w-full h-full relative cursor-crosshair">
          <canvas
            ref={canvasRef}
            width={1200}
            height={800}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onWheel={handleWheel}
            className="w-full h-full block"
          />

          {/* Floating Controls */}
          <div className="absolute bottom-5 right-5 flex flex-col space-y-1.5 bg-slate-900/80 backdrop-blur border border-slate-800 p-1.5 rounded-lg shadow-xl">
            <button
              onClick={() => setZoom((z) => Math.min(z * 1.25, 10000))}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={() => setZoom((z) => Math.max(z * 0.8, 5))}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              onClick={resetView}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition"
              title="Reset View"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>

          {/* Dynamic Boundary & Heatmap Legend */}
          <div className="absolute bottom-5 left-5 bg-slate-900/85 backdrop-blur border border-slate-800 p-2.5 rounded-lg shadow-xl text-xs space-y-2">
            {visMode === 'ortho' ? (
              <div>
                <span className="font-semibold text-slate-400 block text-[10px] uppercase tracking-wider mb-1">
                  Orthogonal Quality Heatmap
                </span>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-emerald-500"></span>
                  <span className="text-slate-300">&gt; 0.75 (Excellent)</span>
                </div>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-yellow-400"></span>
                  <span className="text-slate-300">0.5 - 0.75 (Good)</span>
                </div>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-amber-500"></span>
                  <span className="text-slate-300">0.2 - 0.5 (Fair)</span>
                </div>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-red-500"></span>
                  <span className="text-slate-300">&lt; 0.2 (Poor / Skewed)</span>
                </div>
              </div>
            ) : visMode === 'aspect' ? (
              <div>
                <span className="font-semibold text-slate-400 block text-[10px] uppercase tracking-wider mb-1">
                  Aspect Ratio Heatmap
                </span>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-sky-400"></span>
                  <span className="text-slate-300">1 - 2.5 (Isotropic)</span>
                </div>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-purple-500"></span>
                  <span className="text-slate-300">2.5 - 10 (Moderate)</span>
                </div>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-amber-500"></span>
                  <span className="text-slate-300">10 - 30 (BL inflation)</span>
                </div>
                <div className="flex items-center space-x-1.5 text-[10px]">
                  <span className="w-2.5 h-2.5 rounded bg-red-500"></span>
                  <span className="text-slate-300">&gt; 30 (High aspect)</span>
                </div>
              </div>
            ) : (
              <div>
                <span className="font-semibold text-slate-400 block text-[10px] uppercase tracking-wider mb-1">
                  Boundaries
                </span>
                <div className="flex items-center space-x-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  <span className="text-slate-300">Wall (`walls`)</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-500"></span>
                  <span className="text-slate-300">Inlet (`inlet`)</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500"></span>
                  <span className="text-slate-300">Outlet (`outlet`)</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span>
                  <span className="text-slate-300">Farfield (`farfield`)</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* y+ Calculator Modal */}
      {showYPlusModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Calculator className="w-5 h-5 text-sky-400" />
                <span className="font-bold text-white text-sm">CFD y+ First-Cell Calculator</span>
              </div>
              <button
                onClick={() => setShowYPlusModal(false)}
                className="text-slate-400 hover:text-white text-xs"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-slate-400 block mb-1">Freestream Velocity (U∞): {yPlusVelocity} m/s</span>
                <input
                  type="number"
                  step="1"
                  value={yPlusVelocity}
                  onChange={(e) => setYPlusVelocity(parseFloat(e.target.value) || 1.0)}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono"
                />
              </div>
              <div>
                <span className="text-slate-400 block mb-1">Reference Length / Chord (L): {yPlusChord} m</span>
                <input
                  type="number"
                  step="0.1"
                  value={yPlusChord}
                  onChange={(e) => setYPlusChord(parseFloat(e.target.value) || 0.1)}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono"
                />
              </div>
              <div>
                <span className="text-slate-400 block mb-1">Target y+ (e.g. 1.0 for SST k-ω, 30 for Wall Funcs)</span>
                <input
                  type="number"
                  step="0.5"
                  value={targetYPlus}
                  onChange={(e) => setTargetYPlus(parseFloat(e.target.value) || 1.0)}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono"
                />
              </div>

              {calculatedYPlusData && (
                <div className="bg-slate-950 p-2.5 rounded border border-slate-800 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between text-slate-400">
                    <span>Reynolds Number (Re):</span>
                    <span className="text-sky-400">{calculatedYPlusData.reynolds_number.toExponential(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Friction Velocity (u_tau):</span>
                    <span className="text-slate-200">{calculatedYPlusData.friction_velocity.toFixed(3)} m/s</span>
                  </div>
                  <div className="flex justify-between text-amber-300 font-bold pt-1 border-t border-slate-800">
                    <span>1st Cell Height (y1):</span>
                    <span>{calculatedYPlusData.first_layer_height.toExponential(3)} m</span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex space-x-2 pt-2 border-t border-slate-800">
              <button
                onClick={handleCalculateYPlus}
                className="flex-1 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold py-1.5 px-3 rounded text-xs transition"
              >
                Compute & Apply y1
              </button>
              <button
                onClick={() => setShowYPlusModal(false)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 py-1.5 px-3 rounded text-xs transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
