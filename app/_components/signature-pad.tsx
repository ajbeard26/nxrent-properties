"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

interface SignaturePadProps {
  /** Called with a base64 PNG data-URL whenever the signature changes, or null when cleared. */
  onChange: (dataUrl: string | null) => void;
  /** Optional extra className on the outer wrapper. */
  className?: string;
  /** Height in px (default 160). */
  height?: number;
  disabled?: boolean;
}

/**
 * Canvas-based handwriting signature pad.
 *
 * Supports mouse and touch input. Outputs a base64 PNG data-URL suitable for
 * storing in the DB and embedding in PDFs via pdfkit's doc.image().
 */
export function SignaturePad({ onChange, className = "", height = 160, disabled = false }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing   = useRef(false);
  const lastPt    = useRef<{ x: number; y: number } | null>(null);
  const [isEmpty, setIsEmpty] = useState(true);

  // Scale the canvas for device pixel ratio so signatures look crisp on Retina.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width  = rect.width  * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth   = 2;
    ctx.lineCap     = "round";
    ctx.lineJoin    = "round";
  }, []);

  function getPoint(e: React.MouseEvent | React.TouchEvent): { x: number; y: number } | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if ("touches" in e) {
      const t = e.touches[0];
      if (!t) return null;
      return { x: t.clientX - rect.left, y: t.clientY - rect.top };
    }
    return { x: (e as React.MouseEvent).clientX - rect.left, y: (e as React.MouseEvent).clientY - rect.top };
  }

  function startDraw(e: React.MouseEvent | React.TouchEvent) {
    if (disabled) return;
    e.preventDefault();
    drawing.current = true;
    lastPt.current  = getPoint(e);
  }

  function moveDraw(e: React.MouseEvent | React.TouchEvent) {
    if (!drawing.current || disabled) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx    = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const pt = getPoint(e);
    if (!pt) return;
    const from = lastPt.current ?? pt;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPt.current = pt;
    if (isEmpty) {
      setIsEmpty(false);
      onChange(canvas.toDataURL("image/png"));
    } else {
      onChange(canvas.toDataURL("image/png"));
    }
  }

  function endDraw() {
    drawing.current = false;
    lastPt.current  = null;
  }

  function clear() {
    const canvas = canvasRef.current;
    const ctx    = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setIsEmpty(true);
    onChange(null);
  }

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div
        className={`relative overflow-hidden rounded-xl border-2 transition ${
          disabled
            ? "border-slate-100 bg-slate-50 opacity-60"
            : isEmpty
            ? "border-dashed border-slate-300 bg-slate-50 hover:border-slate-400"
            : "border-slate-900 bg-white"
        }`}
        style={{ height }}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
          style={{ height, width: "100%" }}
          onMouseDown={startDraw}
          onMouseMove={moveDraw}
          onMouseUp={endDraw}
          onMouseLeave={endDraw}
          onTouchStart={startDraw}
          onTouchMove={moveDraw}
          onTouchEnd={endDraw}
          aria-label="Signature pad — draw your signature"
        />
        {isEmpty && !disabled ? (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400 select-none">
            Draw your signature here
          </span>
        ) : null}
        {/* Baseline guide */}
        <div className="pointer-events-none absolute bottom-8 left-8 right-8 border-b border-dashed border-slate-200" />
      </div>

      <div className="flex items-center justify-between">
        <p className="text-[11px] text-slate-400">Use mouse or finger to sign above</p>
        {!isEmpty ? (
          <button
            type="button"
            onClick={clear}
            disabled={disabled}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}
