import React from "react";
import { colors } from "../theme";

/**
 * 단지 정보(K-apt, 2026-12-28 사용자 요청: "B1 진행해줘").
 *
 * <p>실거래 자료에는 <b>몇 세대짜리 단지인지</b>가 없었다. 국토교통부 공동주택관리정보시스템(K-apt) 자료를 서버
 * (`sj-lab-estate` 단지 상세 응답의 `kapt`)가 붙여 주면 이 칸이 그린다. 못 맞춘 단지 · 아직 수집 전이면 `kapt` 가
 * null 이고 칸을 그리지 않는다(빈 칸으로 두면 "자료가 0" 으로 읽힌다).
 *
 * <p>한 실거래 단지에 K-apt 단지가 둘 이상 붙으면 서버가 세대수 · 동수 · 주차를 더해 준다(`kapt_count`).
 * 세대당 주차도 서버가 낸다 — 비교 창과 같은 값을 쓰게.
 */
function KaptInfo({ kapt }) {
  if (!kapt) return null;
  const rows = kaptRows(kapt);
  if (rows.length === 0) return null;
  return (
    <div style={boxStyle}>
      <div style={headStyle}>
        <span style={titleStyle}>단지 정보</span>
        <span style={noteStyle}>공동주택관리정보(K-apt)</span>
      </div>
      <div style={gridStyle}>
        {rows.map(([label, value]) => (
          <div key={label} style={rowStyle}>
            <span style={labelStyle}>{label}</span>
            <span style={valueStyle}>{value}</span>
          </div>
        ))}
      </div>
      {Number(kapt.kapt_count) > 1 && (
        <p style={footStyle}>
          관리 단지 {kapt.kapt_count}곳({kapt.kapt_name})이 실거래에서 한 단지로 묶여 있어 더해서 보여 줍니다.
        </p>
      )}
    </div>
  );
}

/** [이름, 값] 줄 목록. 값이 없는 줄은 뺀다. 비교 창 · 보고서가 쓸 수 있게 따로 둔다. */
export function kaptRows(kapt) {
  if (!kapt) return [];
  const rows = [];
  const scale = [
    num(kapt.households) ? `${fmt(kapt.households)}세대` : null,
    num(kapt.dong_cnt) ? `${fmt(kapt.dong_cnt)}개 동` : null,
    num(kapt.top_floor) ? `최고 ${kapt.top_floor}층` : null,
  ].filter(Boolean);
  if (scale.length) rows.push(["규모", scale.join(" · ")]);

  if (num(kapt.parking_total)) {
    const parts = [`${fmt(kapt.parking_total)}대`];
    if (kapt.parking_per_household != null) parts.push(`세대당 ${Number(kapt.parking_per_household).toFixed(2)}대`);
    if (num(kapt.parking_under) && num(kapt.parking_total)) {
      parts.push(`지하 ${Math.round((Number(kapt.parking_under) / Number(kapt.parking_total)) * 100)}%`);
    }
    rows.push(["주차", parts.join(" · ")]);
  }
  if (kapt.heat_type) rows.push(["난방", kapt.heat_type]);
  const build = [kapt.hall_type, kapt.structure].filter(Boolean);
  if (build.length) rows.push(["구조", build.join(" · ")]);
  if (kapt.builder) rows.push(["시공사", kapt.builder]);
  if (kapt.use_date) rows.push(["사용승인", formatDate(kapt.use_date)]);
  const manage = [kapt.sale_type, kapt.mgr_type].filter(Boolean);
  if (manage.length) rows.push(["관리", manage.join(" · ")]);

  const facility = [
    num(kapt.elevator_cnt) ? `승강기 ${fmt(kapt.elevator_cnt)}대` : null,
    num(kapt.cctv_cnt) ? `CCTV ${fmt(kapt.cctv_cnt)}대` : null,
    num(kapt.ev_charger_cnt) ? `전기차 충전 ${fmt(kapt.ev_charger_cnt)}기` : null,
  ].filter(Boolean);
  if (facility.length) rows.push(["설비", facility.join(" · ")]);

  // 전용면적별 세대 — 있는 구간만(전부 한 구간이면 그 한 줄만)
  const mix = [
    ["60㎡ 이하", kapt.hh_60],
    ["60~85㎡", kapt.hh_85],
    ["85~135㎡", kapt.hh_135],
    ["135㎡ 초과", kapt.hh_136],
  ]
    .filter(([, v]) => num(v))
    .map(([k, v]) => `${k} ${fmt(v)}`);
  if (mix.length) rows.push(["면적 구성", mix.join(" · ")]);

  const subway = [[kapt.subway_line, kapt.subway_station].filter(Boolean).join(" "), kapt.subway_walk]
    .filter(Boolean)
    .join(" · ");
  if (subway) rows.push(["지하철", subway]);
  return rows;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0;
}

function fmt(v) {
  return Number(v).toLocaleString("ko-KR");
}

function formatDate(s) {
  const d = String(s);
  if (d.length >= 8) return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;
  return d;
}

const boxStyle = {
  marginTop: "0.5rem",
  padding: "0.55rem 0.7rem",
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  background: colors.raised,
};
const headStyle = { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "0.5rem" };
const titleStyle = { fontSize: "0.8rem", fontWeight: 600, color: colors.textSoft };
const noteStyle = { fontSize: "0.72rem", color: colors.textFaint };
const gridStyle = { display: "flex", flexDirection: "column", gap: "0.25rem", marginTop: "0.35rem" };
const rowStyle = { display: "flex", alignItems: "baseline", gap: "0.45rem", fontSize: "0.82rem", minWidth: 0 };
const labelStyle = { flex: "0 0 4.2rem", color: colors.textSoft };
// 시공사 · 면적 구성은 길 수 있다 — 자르지 않고 줄을 바꾼다(폰에서도 다 읽히게)
const valueStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  color: colors.text,
  fontVariantNumeric: "tabular-nums",
  overflowWrap: "anywhere",
};
const footStyle = { margin: "0.4rem 0 0", fontSize: "0.72rem", color: colors.textFaint, lineHeight: 1.45 };

export default KaptInfo;
