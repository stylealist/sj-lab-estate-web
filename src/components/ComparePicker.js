import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  fetchFavorites,
  fetchNotes,
  fetchRecent,
  fetchReviews,
  fetchSimilarComplexes,
  formatManwon,
} from "../api";
import { checkbox, colors, ghostButton, primaryButton } from "../theme";
import useIsPhone from "../useIsPhone";
import ComplexCompare from "./ComplexCompare";

/**
 * 이 단지와 비교할 곳 고르기(2026-12-28 사용자 요청: "특정 단지를 눌렀을 때 비교하는 기능도
 * 만들 수 있어?" → "고르는 창").
 *
 * <p>전에는 비교 창을 마이페이지 · 지도 패널의 <b>관심 단지 목록</b>에서만 열 수 있었다. 단지를 보고
 * 있다가 "이 단지를 다른 곳과 견줘 보고 싶다" 고 생각해도 관심에 담고 → 다른 화면으로 가서 → 다시
 * 골라야 했다. 이 창은 <b>지금 단지를 고정</b>하고 세 곳에서 후보를 모은다.
 *   - 비슷한 단지(fast-api-ai) — 앞 3곳을 <b>미리 체크</b>해 두어 "비교" 만 눌러도 된다
 *   - 관심 단지 · 최근 본 단지 — <b>같은 매물 종류만</b>(아파트 비교 창에 오피스텔을 넣으면 상세를 못 받는다)
 * 한 단지가 여러 묶음에 있으면 앞 묶음에만 두고 이름표("관심" · "최근 본")를 붙인다.
 *
 * <p>비교 창(`ComplexCompare`)을 그대로 쓴다 — 새 API 는 없다. 비교 창을 닫으면 이 창으로 돌아와
 * 고른 것을 고칠 수 있다.
 */
const PICK_MAX = 3; // 지금 단지 + 3곳 = 비교 창 상한 4곳
const SIMILAR_LIMIT = 6;
const PRECHECK = 3;

function samePropertyType(row, propertyType) {
  return (row.property_type || "apt") === propertyType;
}

function ComparePicker({ propertyType, aptSeq, aptNm, umdNm, memberReady, reviewReady, onClose }) {
  const isPhone = useIsPhone();
  const [loading, setLoading] = useState(true);
  const [similar, setSimilar] = useState(null);
  const [favorites, setFavorites] = useState([]);
  const [recent, setRecent] = useState([]);
  const [notes, setNotes] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [picked, setPicked] = useState([]);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    // 하나가 실패해도 나머지 묶음은 그린다 — 비슷한 단지 서버가 멈춰도 관심 단지로는 비교할 수 있어야 한다
    Promise.all([
      fetchSimilarComplexes(propertyType, aptSeq, SIMILAR_LIMIT).catch(() => null),
      memberReady ? fetchFavorites().catch(() => null) : null,
      memberReady ? fetchRecent().catch(() => null) : null,
      memberReady ? fetchNotes().catch(() => null) : null,
      reviewReady ? fetchReviews().catch(() => null) : null,
    ]).then(([sim, fav, rec, note, review]) => {
      if (!alive) return;
      const simItems = sim && sim.ready && sim.available !== false ? sim.items || [] : [];
      setSimilar({ items: simItems, ready: Boolean(sim && sim.ready), available: !sim || sim.available !== false });
      setFavorites((fav && fav.items) || []);
      setRecent((rec && rec.items) || []);
      setNotes((note && note.items) || []);
      setReviews((review && review.items) || []);
      // 비슷한 단지 앞 3곳을 미리 체크한다 — 고르는 단계가 있어도 한 번에 열 수 있게
      setPicked(simItems.filter((row) => row.apt_seq !== aptSeq).slice(0, PRECHECK).map((row) => row.apt_seq));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [propertyType, aptSeq, memberReady, reviewReady]);

  // Esc 로 닫는다. 비교 창이 열려 있을 때는 그 창이 Esc 를 받으므로 여기서는 듣지 않는다(둘 다 닫히면 안 된다)
  useEffect(() => {
    if (comparing) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [comparing, onClose]);

  const favKeys = useMemo(() => new Set(favorites.map((row) => row.apt_seq)), [favorites]);
  const recentKeys = useMemo(() => new Set(recent.map((row) => row.apt_seq)), [recent]);

  /** 세 묶음. 같은 단지는 앞 묶음에만 두고, 지금 단지와 다른 매물 종류는 뺀다. */
  const groups = useMemo(() => {
    const seen = new Set([aptSeq]);
    const take = (rows) =>
      rows.filter((row) => {
        if (!row || !row.apt_seq || seen.has(row.apt_seq)) return false;
        seen.add(row.apt_seq);
        return true;
      });
    const simRows = take((similar && similar.items) || []);
    const favRows = take(favorites.filter((row) => samePropertyType(row, propertyType)));
    const recentRows = take(recent.filter((row) => samePropertyType(row, propertyType)));
    return [
      { key: "similar", title: "비슷한 단지", rows: simRows, empty: similarEmptyText(similar) },
      { key: "favorite", title: "관심 단지", rows: favRows, empty: memberReady ? "같은 종류의 다른 관심 단지가 없습니다." : null },
      { key: "recent", title: "최근 본 단지", rows: recentRows, empty: memberReady ? "같은 종류의 다른 최근 본 단지가 없습니다." : null },
    ];
  }, [aptSeq, similar, favorites, recent, propertyType, memberReady]);

  const rowByKey = useMemo(() => {
    const map = {};
    groups.forEach((group) => group.rows.forEach((row) => (map[row.apt_seq] = row)));
    return map;
  }, [groups]);

  const toggle = (key) => {
    setPicked((prev) => {
      if (prev.indexOf(key) !== -1) return prev.filter((k) => k !== key);
      if (prev.length >= PICK_MAX) return prev;
      return [...prev, key];
    });
  };

  // 비교 창에 넘길 값 — 지금 단지가 맨 앞, 나머지는 고른 순서대로
  const compareItems = useMemo(() => {
    const head = { apt_seq: aptSeq, apt_nm: aptNm, umd_nm: umdNm };
    const rest = picked
      .map((key) => rowByKey[key])
      .filter(Boolean)
      .map((row) => ({ apt_seq: row.apt_seq, apt_nm: row.apt_nm, umd_nm: row.umd_nm, sgg_nm: row.sgg_nm }));
    return [head, ...rest];
  }, [aptSeq, aptNm, umdNm, picked, rowByKey]);

  const noteMap = useMemo(() => {
    const map = {};
    notes.forEach((row) => (map[row.apt_seq] = row.note));
    favorites.forEach((row) => {
      if (row.note) map[row.apt_seq] = row.note;
    });
    return map;
  }, [notes, favorites]);
  const reviewMap = useMemo(() => {
    const map = {};
    reviews.forEach((row) => {
      if (row && row.apt_seq) map[row.apt_seq] = row;
    });
    return map;
  }, [reviews]);

  if (comparing) {
    return (
      <ComplexCompare
        propertyType={propertyType}
        items={compareItems}
        notes={noteMap}
        reviews={reviewMap}
        onClose={() => setComparing(false)}
      />
    );
  }

  const full = picked.length >= PICK_MAX;
  const canCompare = picked.length >= 1;

  return createPortal(
    <div
      style={isPhone ? backdropPhoneStyle : backdropStyle}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div style={isPhone ? sheetPhoneStyle : sheetStyle} role="dialog" aria-modal="true" aria-label="비교할 단지 고르기">
        <div style={headStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={titleStyle}>비교할 단지 고르기</div>
            {/* 이름 뒤에 조사를 붙이지 않는다 — 숫자 · 영문으로 끝나는 단지 이름이 많아 "와/과" 가 자주 어긋난다 */}
            <div style={subStyle}>
              기준 단지 <span style={fixedNameStyle}>{aptNm || aptSeq}</span>
              {umdNm ? ` · ${umdNm}` : ""}
            </div>
            <div style={subStyle}>함께 놓을 곳을 {PICK_MAX}곳까지 고르세요.</div>
          </div>
          <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기" title="닫기">
            ✕
          </button>
        </div>

        <div style={bodyStyle}>
          {loading ? (
            <p style={waitStyle}>후보를 모으는 중…</p>
          ) : (
            groups.map((group) =>
              group.rows.length === 0 && !group.empty ? null : (
                <section key={group.key} style={groupStyle}>
                  <h3 style={groupTitleStyle}>
                    {group.title}
                    {group.rows.length > 0 && <span style={groupCountStyle}>{group.rows.length}</span>}
                  </h3>
                  {group.rows.length === 0 ? (
                    <p style={emptyStyle}>{group.empty}</p>
                  ) : (
                    <ul style={listStyle}>
                      {group.rows.map((row) => {
                        const on = picked.indexOf(row.apt_seq) !== -1;
                        const locked = !on && full;
                        const tags = [];
                        if (group.key !== "favorite" && favKeys.has(row.apt_seq)) tags.push("관심");
                        if (group.key === "similar" && recentKeys.has(row.apt_seq)) tags.push("최근 본");
                        return (
                          <li key={row.apt_seq} style={{ listStyle: "none" }}>
                            <label style={on ? rowOnStyle : locked ? rowLockedStyle : rowStyle}>
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={locked}
                                onChange={() => toggle(row.apt_seq)}
                                style={checkbox(on)}
                                aria-label={`${row.apt_nm || row.apt_seq} 비교에 넣기`}
                              />
                              <span style={rowTextStyle}>
                                <span style={rowNameLineStyle}>
                                  <span style={rowNameStyle}>{row.apt_nm || row.apt_seq}</span>
                                  {tags.map((tag) => (
                                    <span key={tag} style={tagStyle}>
                                      {tag}
                                    </span>
                                  ))}
                                </span>
                                <span style={rowSubStyle}>{rowSubText(row, group.key)}</span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )
            )
          )}
        </div>

        <div style={footStyle}>
          <span style={footCountStyle}>
            {canCompare ? `이 단지 포함 ${picked.length + 1}곳` : "한 곳 이상 고르세요"}
            {full && <span style={footFullStyle}> · {PICK_MAX}곳을 다 골랐습니다</span>}
          </span>
          <button
            type="button"
            style={canCompare ? compareButtonStyle : compareButtonOffStyle}
            disabled={!canCompare}
            onClick={() => setComparing(true)}
          >
            비교
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function similarEmptyText(similar) {
  if (!similar) return null;
  if (!similar.available) return "이 단지는 비슷한 단지를 찾지 않습니다.";
  if (!similar.ready) return "비슷한 단지를 찾는 서버가 아직 준비 중입니다.";
  return "견줄 만한 비슷한 단지가 없습니다.";
}

/** 줄 아래 한 줄 — 비슷한 단지는 거리 · 평당가 · 준공, 나머지는 동네. */
function rowSubText(row, groupKey) {
  const parts = [];
  if (row.sgg_nm && groupKey === "similar" && row.same_sgg === false) parts.push(row.sgg_nm);
  if (row.umd_nm) parts.push(row.umd_nm);
  if (groupKey === "similar") {
    const km = Number(row.distance_km);
    if (Number.isFinite(km)) parts.push(km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)}km`);
    if (Number(row.price_per_pyeong) > 0) parts.push(`평당 ${formatManwon(Number(row.price_per_pyeong))}`);
    if (Number(row.build_year) > 0) parts.push(`${row.build_year}년`);
  }
  return parts.join(" · ");
}

const backdropStyle = {
  position: "fixed",
  inset: 0,
  // 비교 창 · 임장 창과 같은 층 — 헤더(1000)보다 위라야 닫기 버튼이 가리지 않는다
  zIndex: 1050,
  background: "rgba(4, 9, 20, 0.62)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};

const backdropPhoneStyle = { ...backdropStyle, padding: "0.5rem", alignItems: "stretch" };

const sheetStyle = {
  width: "min(32rem, 100%)",
  maxHeight: "86vh",
  display: "flex",
  flexDirection: "column",
  borderRadius: "14px",
  background: colors.shell,
  border: `1px solid ${colors.line}`,
  boxShadow: colors.shadow,
  overflow: "hidden",
  color: colors.text,
};

const sheetPhoneStyle = { ...sheetStyle, width: "100%", maxHeight: "none" };

const headStyle = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "0.8rem",
  padding: "0.9rem 1.1rem",
  borderBottom: `1px solid ${colors.line}`,
};

const titleStyle = { fontSize: "1rem", fontWeight: 700, color: colors.text };
const subStyle = { marginTop: "0.2rem", fontSize: "0.76rem", color: colors.textFaint, lineHeight: 1.45 };
const fixedNameStyle = { color: colors.textSoft, fontWeight: 600 };

const closeStyle = {
  ...ghostButton,
  width: "1.9rem",
  height: "1.9rem",
  padding: 0,
  justifyContent: "center",
  flexShrink: 0,
};

const bodyStyle = {
  flex: "1 1 auto",
  minHeight: 0,
  overflowY: "auto",
  padding: "0.4rem 1.1rem 0.9rem",
};

const waitStyle = { margin: "1.2rem 0", fontSize: "0.82rem", color: colors.textFaint, textAlign: "center" };

const groupStyle = { marginTop: "0.8rem" };

const groupTitleStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  margin: "0 0 0.4rem",
  fontSize: "0.78rem",
  fontWeight: 700,
  color: colors.textSoft,
};

const groupCountStyle = { fontSize: "0.7rem", fontWeight: 600, color: colors.textFaint };

const emptyStyle = { margin: 0, fontSize: "0.76rem", color: colors.textFaint };

const listStyle = { margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.35rem" };

const rowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.65rem",
  padding: "0.55rem 0.7rem",
  borderRadius: "10px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  cursor: "pointer",
};

const rowOnStyle = { ...rowStyle, border: `1px solid ${colors.accent}`, background: colors.accentSoft };
const rowLockedStyle = { ...rowStyle, opacity: 0.5, cursor: "default" };

const rowTextStyle = { display: "flex", flexDirection: "column", minWidth: 0, gap: "0.15rem" };
const rowNameLineStyle = { display: "flex", alignItems: "center", gap: "0.35rem", minWidth: 0 };
const rowNameStyle = {
  fontSize: "0.86rem",
  fontWeight: 600,
  color: colors.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const rowSubStyle = { fontSize: "0.72rem", color: colors.textFaint, overflowWrap: "anywhere" };

const tagStyle = {
  flexShrink: 0,
  fontSize: "0.64rem",
  fontWeight: 700,
  padding: "0.05rem 0.4rem",
  borderRadius: "999px",
  border: `1px solid ${colors.warnLine}`,
  background: colors.warnSoft,
  color: colors.warn,
};

const footStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.8rem",
  padding: "0.75rem 1.1rem",
  borderTop: `1px solid ${colors.line}`,
};

const footCountStyle = { fontSize: "0.78rem", color: colors.textSoft, minWidth: 0 };
const footFullStyle = { color: colors.textFaint };

const compareButtonStyle = { ...primaryButton, padding: "0.45rem 1.3rem", flexShrink: 0 };
const compareButtonOffStyle = { ...compareButtonStyle, opacity: 0.45, cursor: "default" };

export default ComparePicker;
