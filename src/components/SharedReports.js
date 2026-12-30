import React, { useEffect, useState } from "react";
import { fetchShares, revokeShare, shareLink } from "../api";
import { colors, ghostButton, hint } from "../theme";

/*
  **내가 공유한 보고서 링크**(2026-12-30, 내 임장 노트 → 공유 탭).

  링크는 끌 때까지 열려 있습니다(사용자 결정). 그래서 무엇을 누구에게 열어 두었는지 보고 끌
  자리가 꼭 있어야 합니다. 끈 링크는 다시 켜지 않습니다 — 다시 나누려면 비교 창 · 기록 창에서
  새 링크를 만듭니다.

  카드마다 담은 단지 · 만든 날 · 열어 본 횟수(누가 열었는지는 남기지 않습니다)를 적습니다.
*/
function SharedReports({ reloadKey }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    let alive = true;
    setError("");
    fetchShares()
      .then((data) => {
        if (alive) setItems((data && data.items) || []);
      })
      .catch((e) => {
        if (!alive) return;
        setItems([]);
        setError((e && e.message) || "공유 목록을 불러오지 못했습니다.");
      });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  const revoke = (shareId) => {
    revokeShare(shareId)
      .then(() => {
        setItems((prev) => (prev || []).filter((row) => row.share_id !== shareId));
        setConfirmId(null);
      })
      .catch((e) => setError((e && e.message) || "링크를 끄지 못했습니다."));
  };

  const copy = (row) => {
    const link = shareLink(row.share_token);
    const done = () => {
      setCopiedId(row.share_id);
      setTimeout(() => setCopiedId(null), 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, () => window.prompt("링크를 복사해 주세요", link));
    } else {
      window.prompt("링크를 복사해 주세요", link);
    }
  };

  if (items === null) {
    return <div style={hint}>불러오는 중…</div>;
  }

  return (
    <div>
      {error && <div style={errorStyle}>{error}</div>}
      {items.length === 0 ? (
        <div style={emptyStyle}>
          <b style={emptyTitleStyle}>공유한 보고서가 없습니다</b>
          임장 기록 창이나 단지 비교 창의 <b>링크 공유</b> 를 누르면 로그인 없이 볼 수 있는 링크가
          만들어지고, 여기에서 끌 수 있습니다.
        </div>
      ) : (
        <div style={gridStyle}>
          {items.map((row) => {
            const names = (row.items || []).map((item) => item.apt_nm || item.apt_seq);
            return (
              <div key={row.share_id} style={cardStyle}>
                <div style={titleStyle}>{row.title || names.join(" · ")}</div>
                <div style={metaStyle}>
                  {names.length}곳{row.title ? ` · ${names.join(" · ")}` : ""}
                </div>
                <div style={metaStyle}>
                  {row.reg_date} 만듦 · 열어 본 횟수 {Number(row.view_count) || 0}번
                  {row.last_view_at ? ` (마지막 ${row.last_view_at})` : ""}
                </div>
                {confirmId === row.share_id ? (
                  <div style={confirmStyle}>
                    끄면 이 링크로는 다시 볼 수 없습니다. 다시 켤 수 없습니다.
                    <div style={rowStyle}>
                      <span style={{ flex: 1 }} />
                      <button type="button" style={ghostButton} onClick={() => setConfirmId(null)}>
                        그대로 두기
                      </button>
                      <button type="button" style={dangerStyle} onClick={() => revoke(row.share_id)}>
                        끄기
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={rowStyle}>
                    <button type="button" style={ghostButton} onClick={() => copy(row)}>
                      {copiedId === row.share_id ? "복사했습니다" : "링크 복사"}
                    </button>
                    <a
                      href={shareLink(row.share_token)}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={linkButtonStyle}
                    >
                      열어 보기
                    </a>
                    <span style={{ flex: 1 }} />
                    <button type="button" style={dangerStyle} onClick={() => setConfirmId(row.share_id)}>
                      끄기
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default SharedReports;

const gridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 18rem), 1fr))",
  gap: "0.7rem",
};

const cardStyle = {
  padding: "0.85rem 0.95rem",
  borderRadius: "12px",
  background: colors.raised,
  border: `1px solid ${colors.line}`,
  display: "grid",
  gap: "0.3rem",
  minWidth: 0,
};

const titleStyle = {
  fontSize: "0.9rem",
  fontWeight: 700,
  color: colors.text,
  overflowWrap: "anywhere",
};

const metaStyle = { ...hint, overflowWrap: "anywhere" };

const rowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  flexWrap: "wrap",
  marginTop: "0.35rem",
};

const linkButtonStyle = { ...ghostButton, textDecoration: "none" };

const dangerStyle = {
  ...ghostButton,
  color: colors.danger,
  border: `1px solid ${colors.dangerLine}`,
  background: colors.dangerSoft,
};

const confirmStyle = {
  ...hint,
  marginTop: "0.35rem",
  padding: "0.55rem 0.65rem",
  borderRadius: "9px",
  background: colors.dangerSoft,
  border: `1px solid ${colors.dangerLine}`,
  color: colors.textSoft,
};

const errorStyle = {
  marginBottom: "0.6rem",
  padding: "0.5rem 0.7rem",
  borderRadius: "8px",
  background: colors.dangerSoft,
  border: `1px solid ${colors.dangerLine}`,
  color: colors.danger,
  fontSize: "0.8rem",
};

const emptyStyle = {
  ...hint,
  padding: "1.2rem 1rem",
  borderRadius: "12px",
  border: `1px dashed ${colors.line}`,
};

const emptyTitleStyle = { display: "block", color: colors.text, fontSize: "0.88rem", marginBottom: "0.3rem" };
