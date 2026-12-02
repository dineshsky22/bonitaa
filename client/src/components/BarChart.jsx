/**
 * Simple grouped bar chart (two series) in plain SVG.
 * data: [{ label, a, b }]
 */
export default function BarChart({ data, aLabel, bLabel, aColor = 'var(--brand)', bColor = 'var(--green)', onBarClick, height = 220 }) {
  const W = 760;
  const H = height;
  const pad = { l: 34, r: 8, t: 12, b: 28 };
  const max = Math.max(1, ...data.map((d) => Math.max(d.a, d.b)));
  const nice = niceMax(max);
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;
  const group = innerW / Math.max(1, data.length);
  const barW = Math.min(26, (group - 10) / 2);
  const y = (v) => pad.t + innerH - (v / nice) * innerH;
  const ticks = [0, nice / 2, nice];

  return (
    <div className="chart">
      <div className="chart-legend">
        <span>
          <i style={{ background: aColor }} /> {aLabel}
        </span>
        <span>
          <i style={{ background: bColor }} /> {bLabel}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${aLabel} and ${bLabel} chart`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="chart-axis">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = pad.l + i * group + group / 2 - barW - 1;
          return (
            <g key={d.label + i} className={onBarClick ? 'chart-col clickable' : 'chart-col'} onClick={() => onBarClick?.(d, i)}>
              <rect x={pad.l + i * group} y={pad.t} width={group} height={innerH} fill="transparent" />
              <rect x={x0} y={y(d.a)} width={barW} height={Math.max(0, pad.t + innerH - y(d.a))} rx="3" fill={aColor}>
                <title>{`${d.label}: ${d.a} ${aLabel}`}</title>
              </rect>
              <rect x={x0 + barW + 2} y={y(d.b)} width={barW} height={Math.max(0, pad.t + innerH - y(d.b))} rx="3" fill={bColor}>
                <title>{`${d.label}: ${d.b} ${bLabel}`}</title>
              </rect>
              <text x={pad.l + i * group + group / 2} y={H - 8} textAnchor="middle" className="chart-axis">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * p;
}
