import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createShare, shareLink } from "../api";
import { colors, ghostButton, hint, input, primaryButton } from "../theme";
import { sheetBody, sheetFoot, sheetFrame, sheetHead } from "../sheetLayout";

/*
  **임장 보고서를 링크로 공유**(2026-12-30 사용자 요청: "보고서 같이보기 해줘").

  보고서는 PDF 로 저장해 파일을 건네야만 보여 줄 수 있었습니다. 이 버튼은 링크를 만들어 바로
  복사 · 보내기를 할 수 있게 합니다. 받는 사람은 **로그인 없이** 봅니다(사용자 결정: 링크가 있는
  누구나 · 사진 · 중개사 · 메모까지 · 끌 때까지 열어 둠).

  - 링크를 열 때마다 **지금 기록**을 읽습니다. 보낸 뒤에 기록을 고치면 받은 사람도 고친 것을 봅니다.
    그래서 창에 그 사실과 "중개사 연락처 · 메모도 함께 보입니다" 를 적습니다 — 무엇이 나가는지
    모르고 보내면 안 됩니다.
  - 끄는 곳은 내 임장 노트의 **공유** 탭입니다.
  - 창은 `document.body` 로 내보냅니다. 비교 창 · 기록 창 위(1100)에 떠야 합니다.

  @param items  `[{apt_seq, property_type, apt_nm, sgg_nm, umd_nm, jibun, build_year}]`
  @param title  링크를 연 사람이 처음 보는 제목(없으면 단지 이름)
*/
function ShareLinkButton({ items, title, label, style, busyStyle, onError }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");

  const make = () => {
    if (busy) return;
    const list = (items || []).filter((item) => item && item.apt_seq);
    if (list.length === 0) {
      if (onError) onError("공유할 단지가 없습니다.");
      return;
    }
    setBusy(true);
    if (onError) onError("");
    createShare(list, title || "")
      .then((created) => setLink(shareLink(created.share_token)))
      .catch((e) => onError && onError((e && e.message) || "링크를 만들지 못했습니다."))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <button
        type="button"
        style={busy ? busyStyle || style : style}
        onClick={make}
        disabled={busy}
        title="링크를 받은 사람이 로그인 없이 이 보고서를 봅니다"
      >
        {busy ? "만드는 중…" : label || "링크로 공유"}
      </button>
      {link && <ShareLinkSheet link={link} title={title} onClose={() => setLink("")} />}
    </>
  );
}

/** 만든 링크를 보여 주고 복사 · 보내기를 하는 창. */
function ShareLinkSheet({ link, title, onClose }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = () => {
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, () => selectAndCopy(done));
    } else {
      selectAndCopy(done);
    }
  };

  // 권한이 막힌 브라우저(http · 오래된 사파리)는 칸을 골라 복사 명령을 쓴다
  const selectAndCopy = (done) => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
    try {
      if (document.execCommand("copy")) done();
    } catch (e) {
      // 고른 채로 둔다 — 손으로 복사할 수 있다
    }
  };

  const send = () => {
    navigator
      .share({ title: title || "임장 보고서", text: "SJ 임장 노트 임장 보고서", url: link })
      .catch(() => {
        // 사람이 보내기 창을 닫은 경우다 — 알릴 것이 없다
      });
  };

  return createPortal(
    <div style={backdropStyle} role="dialog" aria-modal="true" aria-label="보고서 링크">
      <div style={sheetFrame(sheetStyle)}>
        <div style={{ ...sheetHead(), display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={titleStyle}>보고서 링크를 만들었습니다</div>
            <div style={subStyle}>받은 사람은 로그인 없이 봅니다</div>
          </div>
          <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>
        <div style={sheetBody()}>
          <input
            ref={inputRef}
            style={linkStyle}
            value={link}
            readOnly
            onFocus={(event) => event.target.select()}
            aria-label="공유 링크"
          />
          <ul style={listStyle}>
            <li>점수 · 한 줄평 · 사진 · 본 매물(중개사 연락처 포함) · 메모가 함께 보입니다.</li>
            <li>링크를 열 때마다 지금 기록을 보여 줍니다. 기록을 고치면 받은 사람도 고친 것을 봅니다.</li>
            <li>내 임장 노트의 공유 탭에서 끄기 전까지 열려 있습니다.</li>
          </ul>
        </div>
        <div style={{ ...sheetFoot(), display: "flex", gap: "0.45rem", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <a href={link} target="_blank" rel="noopener noreferrer" style={openStyle}>
            열어 보기
          </a>
          {canShare && (
            <button type="button" style={ghostButton} onClick={send}>
              보내기
            </button>
          )}
          <button type="button" style={primaryButton} onClick={copy}>
            {copied ? "복사했습니다" : "링크 복사"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default ShareLinkButton;

const backdropStyle = {
  position: "fixed",
  inset: 0,
  // 비교 창 · 기록 창(1050)보다 위, 사진 크게 보기(1100)와 같은 층
  zIndex: 1100,
  background: "rgba(4, 9, 20, 0.62)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};

const sheetStyle = {
  width: "min(30rem, 100%)",
  maxHeight: "90vh",
  borderRadius: "14px",
  background: colors.shell,
  border: `1px solid ${colors.line}`,
  boxShadow: colors.shadow,
  color: colors.text,
};

const titleStyle = { fontSize: "0.95rem", fontWeight: 700 };
const subStyle = { ...hint, marginTop: "0.15rem" };

const closeStyle = {
  ...ghostButton,
  width: "1.9rem",
  height: "1.9rem",
  padding: 0,
  justifyContent: "center",
  flexShrink: 0,
};

const linkStyle = {
  ...input,
  width: "100%",
  padding: "0.55rem 0.7rem",
  fontSize: "0.8rem",
};

const listStyle = {
  ...hint,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
  margin: "0.7rem 0 0",
  paddingLeft: "1.1rem",
  display: "grid",
  gap: "0.25rem",
};

const openStyle = {
  ...ghostButton,
  textDecoration: "none",
};
