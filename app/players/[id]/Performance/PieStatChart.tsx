"use client";

import React from "react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Label } from "recharts";

interface PieStatChartProps {
  W: number;
  L: number;
  height?: number;
  compact?: boolean;
}

/**
 * Modern donut gauge with crisp center win% and W-L pills underneath
 * (no clipped external SVG labels).
 */
export default function PieStatChart({ W, L, height = 128, compact = false }: PieStatChartProps) {
  const total = W + L;
  const winPct = total ? (W / total) * 100 : 0;

  const data =
    total > 0
      ? [
          { name: "Wins", value: W },
          { name: "Losses", value: L },
        ]
      : [{ name: "No matches", value: 1 }];

  const COLORS = total > 0 ? ["#10b981", "#f43f5e"] : ["#334155"];

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height={height}>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              cx="50%"
              cy="50%"
              innerRadius={compact ? 34 : 38}
              outerRadius={compact ? 48 : 54}
              startAngle={90}
              endAngle={-270}
              paddingAngle={total > 0 && W > 0 && L > 0 ? 3 : 0}
              stroke="none"
              isAnimationActive
            >
              {data.map((_, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index]} />
              ))}
              <Label
                value={total > 0 ? `${winPct.toFixed(1)}%` : "—"}
                position="center"
                fill="#FFFFFF"
                style={{ fontSize: compact ? "14px" : "15px", fontWeight: 800 }}
              />
            </Pie>

            {total > 0 && (
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgba(15,23,42,0.95)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  borderRadius: "10px",
                  color: "#f8fafc",
                  fontSize: "0.75rem",
                  padding: "6px 10px",
                }}
                itemStyle={{ color: "#f8fafc" }}
                formatter={(value, name) => [`${value}`, String(name)]}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-1 inline-flex items-center gap-2 text-xs font-bold tabular-nums">
        <span className="text-emerald-400">{W}W</span>
        <span className="text-gray-600">·</span>
        <span className="text-rose-400">{L}L</span>
      </div>
    </div>
  );
}
