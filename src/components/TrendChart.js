import React, { useEffect, useRef, useState } from "react";
import { colors } from "../theme";
import { formatYm, formatYmLong, formatManwon, formatCount } from "../api";

/**
 * 월별 추세 차트 — 막대(거래 건수) + 선(금액).
 *
 * 외부 차트 라이브러리를 쓰지 않고 인라인 SVG 로 그린다.
 * 이 저장소의 구성(React + Webpack, 인라인 스타일)을 sj-lab-openapi-web 과 똑같이 유지하기 위해
 * 의존성을 늘리지 않았다. 값은 <title> 로 달아 마우스를 올리면 보인다.
 *
 * @param items     [{ym, deal_count, ...}] 월 오름차순
 * @param lineKey   선으로 그릴 금액 컬럼(예: avg_amount)
 * @param lineLabel 범례에 쓸 이름
 */
function TrendChart({ items, lineKey, lineLabel, lineColor = colors.accent, barColor = colors.accentBar }) {
  const rows = (items || []).filter((row) => row && row.ym);
  /*
    그래프 폭을 **실제 화면 폭으로** 잰다(2026-12-17 사용자 지적: 그래프 글자가 너무 작아 안 보임).
    종전에는 가로 960 짜리 좌표로 그린 뒤 CSS 로 줄였는데, 왼쪽 패널(약 380px)에서는 통째로
    0.4배가 되어 11px 글자가 4px 남짓이 됐다. 이제 좌표 1 = 화면 1px 이라 글자가 줄지 않는다.
  */
  const boxRef = useRef(null);
  const [boxWidth, setBoxWidth] = useState(360);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setBoxWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [rows.length > 0]);

  if (rows.length === 0) {
    return <p style={emptyStyle}>표시할 데이터가 없습니다. 지역이나 기간을 바꿔 보세요.</p>;
  }

  // 좌표계 — 화면 폭 그대로(1 = 1px). 높이는 폭에 맞춰 200~300px
  const width = Math.max(260, boxWidth);
  const height = Math.round(Math.min(300, Math.max(200, width * 0.5)));
  const padLeft = 34; // 건수 눈금(두세 자리)
  const padRight = 70; // 금액 눈금("12억 8,000")
  const padTop = 14;
  const padBottom = 30;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const maxCount = Math.max(...rows.map((r) => Number(r.deal_count) || 0), 1);
  const lineValues = rows.map((r) => Number(r[lineKey]) || 0);
  const maxLine = Math.max(...lineValues, 1);
  const minLine = Math.min(...lineValues.filter((v) => v > 0), maxLine);
  // 선이 위아래로 붙지 않게 아래쪽에 여유를 둔다
  const lineFloor = Math.max(0, minLine - (maxLine - minLine) * 0.4);

  const step = plotWidth / rows.length;
  const barWidth = Math.max(2, Math.min(26, step * 0.6));

  const xOf = (i) => padLeft + step * i + step / 2;
  const yOfCount = (v) => padTop + plotHeight - (Number(v) || 0) / maxCount * plotHeight;
  const yOfLine = (v) => {
    const span = maxLine - lineFloor || 1;
    return padTop + plotHeight - ((Number(v) || 0) - lineFloor) / span * plotHeight;
  };

  const linePath = rows
    .map((row, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOfLine(row[lineKey]).toFixed(1)}`)
    .join(" ");

  // 눈금 라벨은 겹치지 않을 만큼만 — 라벨 하나에 46px 을 잡고 간격을 벌린다
  const tickEvery = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(plotWidth / 46))));

  return (
    <div ref={boxRef}>
      <div style={legendStyle}>
        <span style={legendItemStyle}>
          <span style={{ ...swatchStyle, background: barColor }} /> 거래 건수
        </span>
        <span style={legendItemStyle}>
          <span style={{ ...swatchStyle, background: lineColor, height: "3px", marginBottom: "3px" }} /> {lineLabel}
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} style={svgStyle} role="img" aria-label={`월별 ${lineLabel} 추세`}>
        {/* 가로 기준선 4개 */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padTop + plotHeight * ratio;
          return (
            <g key={ratio}>
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke={colors.line} strokeWidth="1" />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" style={axisTextStyle}>
                {formatCount(Math.round(maxCount * (1 - ratio)))}
              </text>
              <text x={width - padRight + 8} y={y + 4} style={axisTextStyle}>
                {formatManwon(Math.round(lineFloor + (maxLine - lineFloor) * (1 - ratio)))}
              </text>
            </g>
          );
        })}

        {/* 막대 — 거래 건수 */}
        {rows.map((row, i) => {
          const y = yOfCount(row.deal_count);
          return (
            <rect
              key={`bar-${row.ym}`}
              x={xOf(i) - barWidth / 2}
              y={y}
              width={barWidth}
              height={Math.max(0, padTop + plotHeight - y)}
              fill={barColor}
              rx="2"
            >
              <title>{`${formatYmLong(row.ym)} · ${formatCount(row.deal_count)}건`}</title>
            </rect>
          );
        })}

        {/* 선 — 금액 */}
        <path d={linePath} fill="none" stroke={lineColor} strokeWidth="2.5" strokeLinejoin="round" />
        {rows.map((row, i) => (
          <circle
            key={`dot-${row.ym}`}
            cx={xOf(i)}
            cy={yOfLine(row[lineKey])}
            r={rows.length > 60 ? 1.8 : 3}
            fill={colors.surfaceSolid}
            stroke={lineColor}
            strokeWidth="2"
          >
            <title>{`${formatYmLong(row.ym)} · ${lineLabel} ${formatManwon(row[lineKey])}`}</title>
          </circle>
        ))}

        {/* 가로 축 라벨 */}
        {rows.map((row, i) =>
          i % tickEvery === 0 ? (
            <text key={`tick-${row.ym}`} x={xOf(i)} y={height - 10} textAnchor="middle" style={axisTextStyle}>
              {formatYm(row.ym)}
            </text>
          ) : null
        )}
      </svg>

      <p style={axisNoteStyle}>
        왼쪽 눈금은 거래 건수, 오른쪽 눈금은 금액입니다. 막대·점에 마우스를 올리면 값이 보입니다.
      </p>
    </div>
  );
}

export default TrendChart;

const svgStyle = { width: "100%", height: "auto", display: "block" };

const legendStyle = { display: "flex", gap: "1.1rem", marginBottom: "0.5rem", flexWrap: "wrap" };

const legendItemStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.35rem",
  fontSize: "0.78rem",
  color: colors.textSoft,
};

const swatchStyle = { display: "inline-block", width: "14px", height: "10px", borderRadius: "2px" };

// 눈금 글자 — 좌표가 화면 px 이라 이 크기가 그대로 보인다
const axisTextStyle = { fontSize: "11.5px", fill: colors.textSoft, fontVariantNumeric: "tabular-nums" };

const axisNoteStyle = { fontSize: "0.75rem", color: colors.textFaint, marginTop: "0.4rem" };

const emptyStyle = { fontSize: "0.88rem", color: colors.textSoft, padding: "1.5rem 0" };
