import React, { useEffect, useMemo, useState } from "react";
import { colors } from "../theme";

/*
  날짜 고르개(2026-12-15 사용자 요청).

  **왜 직접 그리나**: `<input type="date">` 의 달력은 **브라우저가 그리는 창**이라 색을
  바꿀 수 없다. 우리 화면은 딥 네이비인데 그 창만 흰 바탕으로 떠 전혀 다른 화면처럼 보였다
  (사용자 지적: "시스템에 있는 달력 ui가 기본 ui인데 시스템 ui와 색에 맞도록 개편해줘").
  `color-scheme: dark` 를 줘도 브라우저 기본 회색일 뿐 우리 색은 아니다.

  그래서 달력을 **우리가 그린다**. 색은 `theme.js` 에서만 가져온다.
*/

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** `YYYY-MM-DD`. **UTC 로 만들지 말 것** — 한국 시간으로 어제가 된다. */
export function toYmd(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** `YYYY-MM-DD` → Date. 시간을 붙이지 않으면 브라우저가 UTC 로 읽는다. */
export function fromYmd(ymd) {
  if (!ymd) return null;
  const date = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function todayYmd() {
  return toYmd(new Date());
}

/** `2026-12-20(토)` — 고른 날을 글로 다시 보여 줄 때. */
export function describeYmd(ymd) {
  const date = fromYmd(ymd);
  if (!date) return "";
  return `${ymd}(${WEEKDAYS[date.getDay()]})`;
}

/**
 * 한 달치 달력.
 *
 * <p><b>칸 수를 6주로 고정한다</b> — 달마다 5주·6주가 바뀌면 달을 넘길 때 창 높이가
 * 출렁여 아래 단추가 움직인다.
 */
export default function DateCalendar({ value, onChange, minYmd }) {
  const today = todayYmd();
  const selected = fromYmd(value);
  const [cursor, setCursor] = useState(() => {
    const base = selected || new Date();
    return { year: base.getFullYear(), month: base.getMonth() };
  });

  /*
    빠른 선택(오늘 · 내일 · 이번 주말)은 달력 바깥에서 날짜만 바꿉니다.
    그때 보고 있는 달이 그대로면 고른 날이 옆 달에 묻힙니다.
    화살표로 달만 넘기는 동안에는 고른 날을 따라가지 않습니다.
  */
  useEffect(() => {
    const date = fromYmd(value);
    if (!date) return;
    setCursor({ year: date.getFullYear(), month: date.getMonth() });
  }, [value]);

  const cells = useMemo(() => {
    const first = new Date(cursor.year, cursor.month, 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      return date;
    });
  }, [cursor]);

  const move = (step) => {
    const next = new Date(cursor.year, cursor.month + step, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  const goToday = () => {
    const now = new Date();
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    onChange(toYmd(now));
  };

  return (
    <div style={wrapStyle}>
      <div style={headStyle}>
        <button type="button" style={navStyle} onClick={() => move(-1)} aria-label="이전 달">
          ‹
        </button>
        <span style={monthStyle}>
          {cursor.year}년 {cursor.month + 1}월
        </span>
        <button type="button" style={navStyle} onClick={() => move(1)} aria-label="다음 달">
          ›
        </button>
        <button type="button" style={todayButtonStyle} onClick={goToday}>
          오늘
        </button>
      </div>

      <div style={gridStyle} role="grid">
        {WEEKDAYS.map((day, index) => (
          <span key={day} style={index === 0 ? sunHeadStyle : index === 6 ? satHeadStyle : dayHeadStyle}>
            {day}
          </span>
        ))}
        {cells.map((date) => {
          const ymd = toYmd(date);
          const outside = date.getMonth() !== cursor.month;
          const disabled = Boolean(minYmd) && ymd < minYmd;
          const isSelected = ymd === value;
          const isToday = ymd === today;
          return (
            <button
              key={ymd}
              type="button"
              disabled={disabled}
              onClick={() => onChange(ymd)}
              aria-pressed={isSelected}
              style={{
                ...cellStyle,
                ...(date.getDay() === 0 ? cellSunStyle : null),
                ...(date.getDay() === 6 ? cellSatStyle : null),
                /* 옆 달 색은 요일 색보다 나중이라 일요일도 같이 가라앉는다 */
                ...(outside ? cellOutsideStyle : null),
                /* 오늘은 테두리로만 알린다 — 칠해 버리면 고른 날과 헷갈린다 */
                ...(isToday ? cellTodayStyle : null),
                ...(isSelected ? cellOnStyle : null),
                ...(disabled ? cellOffStyle : null),
              }}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const wrapStyle = {
  display: "grid",
  gap: "0.45rem",
  padding: "0.6rem",
  borderRadius: "12px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
};

const headStyle = { display: "flex", alignItems: "center", gap: "0.3rem" };

const navStyle = {
  width: "26px",
  height: "26px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  borderRadius: "8px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.95rem",
  fontFamily: "inherit",
  lineHeight: 1,
  cursor: "pointer",
};

const monthStyle = {
  minWidth: "6.4rem",
  textAlign: "center",
  fontSize: "0.86rem",
  fontWeight: 700,
  color: colors.text,
};

const todayButtonStyle = {
  marginLeft: "auto",
  padding: "0.2rem 0.5rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.accent,
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const gridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(7, 1fr)",
  gap: "2px",
};

const dayHeadStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: "22px",
  fontSize: "0.7rem",
  fontWeight: 600,
  color: colors.textFaint,
};

const sunHeadStyle = { ...dayHeadStyle, color: colors.danger };
const satHeadStyle = { ...dayHeadStyle, color: colors.accent };

const cellStyle = {
  height: "32px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  borderRadius: "8px",
  border: "1px solid transparent",
  background: "transparent",
  color: colors.text,
  fontSize: "0.8rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

/* 옆 달 날짜는 지우지 않고 가라앉힌다 — 지우면 줄이 비어 달력이 깨져 보인다 */
const cellOutsideStyle = { color: colors.textFaint, opacity: 0.45 };
const cellSunStyle = { color: colors.danger };
const cellSatStyle = { color: colors.accent };
const cellTodayStyle = { border: `1px solid ${colors.accent}` };
const cellOnStyle = {
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSolid,
  color: "#ffffff",
  fontWeight: 700,
};
const cellOffStyle = { opacity: 0.25, cursor: "not-allowed" };
