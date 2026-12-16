import React from "react";
import { colors } from "../theme";

/*
  단지 상세 머리말의 기능 버튼(2026-12-16 사용자 요청: "한 줄로 아이콘만 세우다 보니 아이콘이
  많아지니까 어떤 게 어떤 기능인지를 알 수가 없고 복잡해 — 깔끔하고 직관적으로").

  **아이콘 아래에 이름을 늘 적는다.** 아이콘만으로는 📅 · 🧭 · 📋 가 무엇인지 눌러 봐야 알았다.
  버튼은 제목 **아래 한 줄을 같은 폭으로 나눠 갖는다** — 제목 옆에 세웠을 때는 버튼이 늘수록
  제목 칸이 눌려 단지 이름 · 주소 · 면적이 네다섯 줄로 쪼개지고 머리말이 길어졌다(실제 발생).

  관심 · 목표가 · 메모 · 계획 · 길찾기 · 기록이 모두 이 한 파일의 모양을 쓴다. 상태는 색으로 보인다.
    - off: 아직 아무것도 안 했다(조용한 테두리)
    - on: 적어 둔 것이 있다(파랑)
    - warn: 담았다 · 기록이 있다 · 목표가에 닿았다(노랑, 별과 같은 색)
    - danger: 한 번 더 누르면 지워진다
*/
const TONES = {
  off: { border: colors.line, background: colors.raised, color: colors.textSoft },
  on: { border: colors.accent, background: colors.accentSoft, color: colors.accent },
  warn: { border: colors.warnLine, background: colors.warnSoft, color: colors.warn },
  danger: { border: colors.dangerLine, background: colors.dangerSoft, color: colors.danger },
};

export function toolButtonStyle(tone = "off") {
  const t = TONES[tone] || TONES.off;
  return {
    position: "relative",
    flex: "1 1 0",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.22rem",
    height: "50px",
    padding: "0 0.15rem",
    boxSizing: "border-box",
    borderRadius: "11px",
    border: `1px solid ${t.border}`,
    background: t.background,
    color: t.color,
    fontFamily: "inherit",
    cursor: "pointer",
  };
}

const iconStyle = { fontSize: "1.05rem", lineHeight: 1 };
const labelStyle = {
  maxWidth: "100%",
  fontSize: "0.68rem",
  fontWeight: 600,
  lineHeight: 1.1,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontVariantNumeric: "tabular-nums",
};
const dotStyle = {
  position: "absolute",
  top: "6px",
  right: "7px",
  width: "6px",
  height: "6px",
  borderRadius: "999px",
  background: "currentColor",
};

/** 아이콘 + 이름 버튼. 나머지 속성(onClick · title · aria-*)은 그대로 버튼에 붙는다. */
export default function ToolButton({ icon, label, tone = "off", dot = false, style, disabled, ...rest }) {
  // 누를 수 없을 때(정보를 받는 중)는 흐리게 — 자리는 그대로 지켜 버튼 줄이 다시 짜이지 않는다
  const look = disabled ? { opacity: 0.45, cursor: "default" } : null;
  return (
    <button type="button" style={{ ...toolButtonStyle(tone), ...style, ...look }} disabled={disabled} {...rest}>
      <span style={iconStyle} aria-hidden="true">
        {icon}
      </span>
      <span style={labelStyle}>{label}</span>
      {dot && <span style={dotStyle} aria-hidden="true" />}
    </button>
  );
}

/** 버튼 줄. 쪽지(메모 · 목표가)가 이 줄 아래에 붙어 뜨므로 `position: relative` 다. */
export const toolbarStyle = {
  position: "relative",
  display: "flex",
  gap: "0.35rem",
  marginTop: "0.7rem",
};
