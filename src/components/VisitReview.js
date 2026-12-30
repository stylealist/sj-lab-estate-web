import React, { useCallback, useEffect, useRef, useState } from "react";
import ToolButton from "./ToolButton";
import { createPortal } from "react-dom";
import {
  deleteReview,
  deleteReviewFile,
  fetchNote,
  fetchReview,
  fetchReviewFileBlob,
  formatManwon,
  isLoggedIn,
  saveReview,
  saveReviewFileCaption,
  uploadReviewFile,
} from "../api";
import { colors, input, primaryButton } from "../theme";
import { sheetBody, sheetFoot, sheetFrame, sheetHead } from "../sheetLayout";
import DateCalendar, { describeYmd } from "./DateCalendar";
import { openVisitReport } from "./visitReport";
import { REVIEW_ITEMS } from "../reviewItems";
import ShareLinkButton from "./ShareLinkButton";
import { useShareReady } from "../shareReady";
import { ASKING_TONE_COLOR, askingRef, listingsOf } from "../askingRef";
import PriceHistory from "./PriceHistory";

/*
  임장 체크리스트(2026-12-01).

  **왜 점수인가** — 메모(`estate_note`)는 자유 글이라 **단지끼리 비교가 안 된다.**
  "주차 빡빡함" 과 "역까지 7분" 을 나란히 놓아도 어느 쪽이 나은지 읽히지 않는다.
  점수를 붙이면 비교 창(`ComplexCompare.js`)에서 가격 옆에 그대로 놓을 수 있다 —
  **공공데이터(객관) 옆에 내가 가 보고 매긴 것(주관)** 이 서는 것이 이 기능의 전부다.

  **머리말에 단추로 선다**(2026-12-01 사용자 지적: "평수랑 같이 나오니까 잘 안 보여").
  처음에는 본문 맨 위에 한 줄 막대였는데, 바로 아래 평형 조각들과 **같은 줄처럼 보여**
  묻혔다. 관심·메모·목표가와 같은 자리(제목 줄)에 두고 눌러서 쪽지로 펼친다.

  **안 매긴 항목은 비워 둔다(0 이 아니다).** 0 으로 두면 "최악" 과 "안 봤음" 이 같은 값이
  되어 평균이 깎인다. 같은 별을 다시 누르면 지워진다.

  **사진·동영상을 붙인다**(2026-12-01 사용자 요청). 점수와 한 줄평만으로는 나중에 기억이
  안 난다 — "주차 빡빡함" 이 어느 정도였는지는 사진 한 장이 글 열 줄보다 빠르다.
*/

// 점수 항목은 `src/reviewItems.js` 에 있다(공유 보고서 번들이 이 화면을 끌고 가지 않게, 2026-12-30).
// 다른 화면이 여기서 가져다 쓰므로 그대로 내보낸다.
export { REVIEW_ITEMS };

const PHOTO_MAX_MB = 10;
const VIDEO_MAX_MB = 30;

/** 별 다섯 개. 점수가 없으면 빈 별, 있으면 그만큼 채운다. */
export function Stars({ value, size }) {
  const score = Number(value) || 0;
  return (
    <span style={{ fontSize: size || "0.8rem", letterSpacing: "0.02em", color: colors.warn }}>
      {"★★★★★".slice(0, score)}
      <span style={{ color: colors.textFaint }}>{"☆☆☆☆☆".slice(0, 5 - score)}</span>
    </span>
  );
}

/**
 * 다녀온 날. `<input type="date">` 의 달력은 브라우저 창이라 색을 못 바꾼다.
 * 같은 달력(`DateCalendar`)을 날짜 칸 아래에 펼친다. 별 줄은 한 줄로 남긴다.
 */
function VisitDateField({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={wrapRef} style={dateWrapStyle}>
      <div style={dateRowStyle}>
        <span style={dateLabelStyle}>다녀온 날</span>
        <button
          type="button"
          style={value ? dateButtonStyle : dateEmptyStyle}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {value ? describeYmd(value) : "날짜 선택"}
        </button>
      </div>
      {open && (
        <div style={datePopStyle}>
          <DateCalendar
            value={value}
            onChange={(ymd) => {
              onChange(ymd);
              setOpen(false);
            }}
          />
          {value && (
            <button
              type="button"
              style={dateClearStyle}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              날짜 지우기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/*
  매물 한 개(2026-12-17). **글자로 들고 있는다**(호가 칸과 같은 까닭). `key` 는 화면에서만
  쓰는 이름표다 — 줄을 지우면 아래 줄이 위로 올라오는데, 순번을 key 로 쓰면 입력칸이 섞인다.
*/
let listingSeq = 0;
const LISTING_FIELDS = ["asking_price", "asking_pyeong", "dong", "floor_info", "agent_nm", "agent_tel", "agent_memo"];
const blankListing = () => {
  listingSeq += 1;
  const one = { key: `l${listingSeq}` };
  LISTING_FIELDS.forEach((field) => {
    one[field] = "";
  });
  return one;
};
const listingToDraft = (listing) => {
  const one = blankListing();
  // 저장된 매물 번호. 실거래 비교를 그 매물에 맞춰 붙이는 데만 쓴다(보내지 않는다)
  one.listing_id = listing.listing_id == null ? null : listing.listing_id;
  LISTING_FIELDS.forEach((field) => {
    one[field] = listing[field] == null ? "" : String(listing[field]);
  });
  return one;
};
const listingFilled = (listing) => LISTING_FIELDS.some((field) => String(listing[field] || "").trim());

const blankDraft = () => {
  /*
    호가·중개사(2026-12-16). **글자로 들고 있는다** — 숫자로 두면 입력 중에 0 이 끼어들고,
    비운 상태(빈 글자)와 0 을 구분할 수 없다. 서버가 빈 글자를 "지움" 으로 받는다.
  */
  const base = {
    visit_date: "",
    remark: "",
    // 매물 여러 개(2026-12-17). 처음에는 빈 매물 한 칸을 둔다 — 예전 호가 칸과 같은 모양이다
    listings: [blankListing()],
  };
  REVIEW_ITEMS.forEach((item) => {
    base[item.key] = 0;
  });
  return base;
};

function VisitReview({
  propertyType,
  aptSeq,
  reviewReady,
  fileReady,
  extraReady,
  // 호가·중개사 칸이 있는지(2026-12-16). 없으면 그 영역만 빠진다
  askingReady,
  onChanged,
  // 보고서 머리말에 넣을 단지 정보 — 상세 화면이 이미 들고 있는 값을 그대로 받는다
  complex,
  /*
    **밖에서도 이 창을 열 수 있다**(2026-12-15). 단지 상세 맨 위의 "내 임장 기록" 칸을 누르면
    열려야 하는데, 여는 상태는 이 안에 있다. 숫자를 받아 **올라갈 때만** 연다 —
    참/거짓으로 받으면 닫은 뒤 다시 누를 때 값이 그대로라 열리지 않는다.
  */
  openSignal,
  /*
    **글자를 함께 적을지**(2026-12-15). 단지 상세 머리말은 단추가 넷이라 아이콘만 두지만
    (아래 주석), 임장 계획 줄은 옆이 모두 글자 단추라 아이콘만 두면 무엇인지 알기 어렵다.
  */
  label,
  // "tool" 이면 단지 상세 머리말의 이름 단 버튼 줄 모양(ToolButton.js)
  variant,
}) {
  const [open, setOpen] = useState(false);
  const openSignalRef = useRef(openSignal);
  useEffect(() => {
    if (openSignal !== openSignalRef.current) {
      openSignalRef.current = openSignal;
      if (openSignal) setOpen(true);
    }
  }, [openSignal]);
  const [row, setRow] = useState(null);
  const [draft, setDraft] = useState(blankDraft);
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [busyFile, setBusyFile] = useState(false);
  const [error, setError] = useState("");
  const [confirmDrop, setConfirmDrop] = useState(false);
  // 보고서를 만드는 동안(사진을 받아 글자로 바꾸는 데 시간이 걸린다)
  const [reporting, setReporting] = useState(false);
  // 크게 보고 있는 첨부(2026-12-01 사용자 지적: "사진이 너무 작아서 보이질 않아")
  const [viewing, setViewing] = useState(null);
  // 이전 가격 보기 창(2026-12-16). 떠 있는 동안 Esc 는 그 창이 먼저 받는다
  const [priceOpen, setPriceOpen] = useState(false);
  // 한 기록에 적을 수 있는 매물 수. 서버가 기록과 함께 알린다(매물 표가 없으면 1)
  const [listingMax, setListingMax] = useState(1);
  const rootRef = useRef(null);
  // 입력칸을 그릴 항목 — 주차는 컬럼이 있을 때만(2026-12-02)
  const items = extraReady ? REVIEW_ITEMS : REVIEW_ITEMS.filter((x) => !x.extra);
  const photoInputRef = useRef(null);
  const videoInputRef = useRef(null);

  const enabled = reviewReady && Boolean(aptSeq) && isLoggedIn();
  const shareReady = useShareReady();

  const applyRow = useCallback((data) => {
    const saved = data && data.saved;
    setRow(saved ? data : null);
    setFiles((data && data.files) || []);
    if (data && data.listing_max != null) setListingMax(Math.max(1, Number(data.listing_max) || 1));
    const base = blankDraft();
    if (saved) {
      REVIEW_ITEMS.forEach((item) => {
        base[item.key] = Number(data[item.key]) || 0;
      });
      base.visit_date = data.visit_date || "";
      base.remark = data.remark || "";
      const saved = listingsOf(data);
      if (saved.length) base.listings = saved.map(listingToDraft);
    }
    setDraft(base);
  }, []);

  // 단지를 바꾸면 쪽지를 닫고 그 단지의 기록을 읽어 둔다(단추에 평균을 보이려면 필요하다)
  useEffect(() => {
    setOpen(false);
    setError("");
    setConfirmDrop(false);
    if (!enabled) {
      setRow(null);
      setFiles([]);
      return undefined;
    }
    let alive = true;
    fetchReview(aptSeq)
      .then((data) => {
        if (alive) applyRow(data);
      })
      .catch(() => {
        if (alive) {
          setRow(null);
          setFiles([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [aptSeq, enabled, applyRow]);

  /*
    **Esc 로 닫는다.** 바탕을 누르는 쪽은 모달이 직접 받는다(`backStyle` 의 `onMouseDown`) —
    종전처럼 document 에서 "쪽지 바깥" 을 감시하면, 모달이 `document.body` 로 나가 있어
    **별을 누르는 것까지 바깥으로 읽혀 바로 닫힌다.**

    큰 창(사진 크게 보기)이 떠 있으면 Esc 는 그쪽이 먼저 받는다 — 한 번에 둘 다 닫히면
    사진을 다시 열기 번거롭다.
  */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !viewing && !priceOpen) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, viewing, priceOpen]);

  if (!enabled) return null;

  /*
    **보고서는 저장한 것이 아니라 지금 화면의 값으로 만든다**(`draft`). 점수를 고치고
    저장을 누르지 않은 채 보고서를 뽑으면 **눈에 보이는 것과 종이가 달라진다.**
    메모는 다른 단추(`FavoriteBar`)가 들고 있어 그때그때 받아 온다 — 없으면 빼고 만든다.
  */
  const makeReport = () => {
    if (reporting) return;
    setReporting(true);
    setError("");
    fetchNote(aptSeq)
      .then((data) => (data && data.note) || "")
      .catch(() => "")
      .then((note) =>
        openVisitReport({
          aptSeq,
          complex: complex || {},
          // 고치지 않은 매물이면 서버가 낸 실거래 비교도 함께 싣는다(고쳤으면 옛 비교는 뺀다)
          review: {
            ...draft,
            listings: draft.listings.filter(listingFilled).map((one) => {
              const saved = savedListingFor(row, draft.listings, one);
              return saved ? { ...pickAskingRef(saved), ...one } : one;
            }),
          },
          files,
          note,
        })
      )
      .then((reason) => {
        if (reason) setError(reason);
      })
      .catch((e) => setError((e && e.message) || "보고서를 만들지 못했습니다."))
      .finally(() => setReporting(false));
  };

  const setScore = (key, score) => {
    // 같은 별을 다시 누르면 지운다 — "잘못 눌렀다" 를 되돌릴 길이 있어야 한다
    setDraft((prev) => ({ ...prev, [key]: prev[key] === score ? 0 : score }));
  };

  const submit = () => {
    if (saving) return;
    setSaving(true);
    setError("");
    /*
      매물은 `listings` 로만 보낸다(2026-12-17). 서버는 매물 표가 없으면 첫 매물을 예전 호가
      칸에 적는다. 비워 둔 매물 칸은 보내지 않는다.
    */
    const { listings, ...rest } = draft;
    saveReview(
      aptSeq,
      {
        ...rest,
        listings: listings.filter(listingFilled).map((one) => {
          const out = {};
          LISTING_FIELDS.forEach((field) => {
            out[field] = String(one[field] || "").trim();
          });
          return out;
        }),
      },
      propertyType
    )
      .then((data) => {
        applyRow(data);
        setOpen(false);
        if (onChanged) onChanged();
      })
      .catch((e) => setError((e && e.message) || "저장하지 못했습니다."))
      .finally(() => setSaving(false));
  };

  const remove = () => {
    if (saving) return;
    setSaving(true);
    deleteReview(aptSeq)
      .then(() => {
        setRow(null);
        setFiles([]);
        setDraft(blankDraft());
        setOpen(false);
        setConfirmDrop(false);
        if (onChanged) onChanged();
      })
      .catch((e) => setError((e && e.message) || "지우지 못했습니다."))
      .finally(() => setSaving(false));
  };

  const pickFile = (kind) => (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = ""; // 같은 파일을 다시 고를 수 있게 비운다
    if (!file) return;
    const maxMb = kind === "VIDEO" ? VIDEO_MAX_MB : PHOTO_MAX_MB;
    // **보내기 전에 한 번 거른다** — 30MB 를 올려 보내고 나서 거절당하면 기다린 시간이 아깝다
    if (file.size > maxMb * 1024 * 1024) {
      setError(`${kind === "VIDEO" ? "동영상" : "사진"}은 ${maxMb}MB까지 올릴 수 있습니다.`);
      return;
    }
    setBusyFile(true);
    setError("");
    uploadReviewFile(aptSeq, kind, file)
      .then((saved) => {
        setFiles((prev) => prev.concat(saved));
        if (onChanged) onChanged();
      })
      .catch((e) => setError((e && e.message) || "올리지 못했습니다."))
      .finally(() => setBusyFile(false));
  };

  /** 첨부 설명을 저장한다. 목록도 바로 고쳐 썸네일 글자가 따라 바뀐다. */
  const saveCaption = (fileId, caption) =>
    saveReviewFileCaption(aptSeq, fileId, caption).then((row) => {
      const next = (row && row.caption) || "";
      setFiles((prev) =>
        prev.map((f) => (String(f.file_id) === String(fileId) ? { ...f, caption: next } : f))
      );
      setViewing((prev) =>
        prev && String(prev.file_id) === String(fileId) ? { ...prev, caption: next } : prev
      );
      return next;
    });

  const dropFile = (fileId) => {
    setBusyFile(true);
    deleteReviewFile(aptSeq, fileId)
      .then(() => {
        setFiles((prev) => prev.filter((f) => String(f.file_id) !== String(fileId)));
        if (onChanged) onChanged();
      })
      .catch((e) => setError((e && e.message) || "지우지 못했습니다."))
      .finally(() => setBusyFile(false));
  };

  const photos = files.filter((f) => f.kind === "PHOTO");
  const videos = files.filter((f) => f.kind === "VIDEO");
  const avg = row && row.score_avg != null ? Number(row.score_avg) : null;

  return (
    <div style={variant === "tool" ? toolRootStyle : rootStyle} ref={rootRef}>
      {variant === "tool" ? (
        /* 기록이 있으면 이름 대신 평균 점수(★4.0)를 적는다 */
        <ToolButton
          icon="📋"
          label={avg != null ? `★${avg.toFixed(1)}` : "임장 기록"}
          tone={row || files.length > 0 ? "warn" : "off"}
          dot={files.length > 0}
          style={{ order: 3 }}
          onClick={() => setOpen((prev) => !prev)}
          title={
            avg != null || files.length > 0
              ? `임장 기록 — ${avg != null ? `평균 ★${avg.toFixed(1)}` : "점수 없음"}` +
                (files.length > 0 ? ` · 사진·동영상 ${files.length}개` : "")
              : "임장 체크리스트 — 가 보고 느낀 점을 점수로"
          }
          aria-label="임장 체크리스트"
          aria-expanded={open}
        />
      ) : (
      <button
        type="button"
        style={{
          ...(row || files.length > 0 ? buttonOnStyle : buttonStyle),
          /*
            **글자를 달면 폭을 풀어 준다**(2026-12-15 사용자 지적: "버튼이 깨져서 나와").
            이 단추는 아이콘만 두려고 폭이 28px 로 **고정**돼 있어, 글자를 넣으면 옆 단추
            위로 삐져나온다.
          */
          ...(label ? { width: "auto", padding: "0 0.5rem", gap: "0.18rem" } : null),
        }}
        onClick={() => setOpen((prev) => !prev)}
        title={
          avg != null || files.length > 0
            ? `임장 기록 — ${avg != null ? `평균 ★${avg.toFixed(1)}` : "점수 없음"}` +
              (files.length > 0 ? ` · 사진·동영상 ${files.length}개` : "")
            : "임장 체크리스트 — 가 보고 느낀 점을 점수로"
        }
        aria-label="임장 체크리스트"
        aria-expanded={open}
      >
        {/*
          **아이콘만 둔다**(2026-12-01). 처음에는 "📋 ★4.0 📎1" 처럼 적었는데, 머리말에 단추가
          넷이 되자 **제목 칸이 눌려 단지 이름·면적이 서너 줄로 쪼개졌다**(사용자 지적:
          "사진을 추가하면 왼쪽 서치바의 UI가 망가져" — 첨부 개수까지 붙으면서 더 벌어졌다).
          관심(★)을 아이콘만으로 바꾼 것과 같은 판단이다. 점수·첨부 개수는 **설명(title)** 과
          쪽지 안에서 본다. 기록이 있으면 모서리에 **점**만 찍어 "뭔가 적어 뒀다"를 알린다.
        */}
        <span style={iconStyle} aria-hidden="true">
          📋
        </span>
        {label && <span style={labelStyle}>{label}</span>}
        {(row || files.length > 0) && <span style={dotStyle} aria-hidden="true" />}
      </button>
      )}

      {/*
        **화면 가운데 모달이다**(2026-12-01 사용자 지적: "임장 팝업이 너무 왼쪽에 몰려 있어").
        종전에는 단추 밑에 붙는 쪽지라 **패널 폭(420px)에 갇혔다** — 사진을 키울 자리가 없었다.
        가운데로 내보내니 폭이 생겨 사진이 두 배 넘게 커진다.

        `document.body` 로 내보내야 한다 — 왼쪽 패널이 접고 펴는 데 쓰는 `transform` 이
        그 안의 `position: fixed` 를 가두는 기준이 된다(비교 창·크게 보기에서 겪은 함정).
      */}
      {open &&
        createPortal(
          <div
            style={backStyle}
            role="dialog"
            aria-modal="true"
            aria-label="임장 체크리스트"
            onMouseDown={(event) => {
              // 바탕을 누르면 닫는다. 안쪽에서 시작한 누름은 무시한다(글자 끌기 중에 닫히지 않게)
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <div style={sheetStyle}>
              <div style={popHeadStyle}>
                <span style={popTitleRowStyle}>
                  임장 체크리스트
                  <button
                    type="button"
                    style={sheetCloseStyle}
                    onClick={() => setOpen(false)}
                    aria-label="닫기"
                  >
                    ✕
                  </button>
                </span>
                {/* 어느 단지의 기록인지 — 내 임장 노트에서 열면 단지 이름이 창 밖에 가려진다 */}
                {complex && complex.aptNm && (
                  <span style={popHintStyle}>
                    {complex.aptNm}
                    {complex.umdNm ? ` · ${complex.umdNm}` : ""}
                  </span>
                )}
              </div>

              {/* 이 칸만 스크롤한다 — 머리(제목 · ✕)와 아래 버튼 줄은 늘 보인다(sheetLayout.js) */}
              <div style={sheetBodyStyle}>

          {/*
            **칸마다 이름표를 붙이고 묶음으로 나눈다**(2026-12-16 사용자 지적: "placeholder 로
            설명이 나와 있지만 입력하면 보이지 않아서 무슨 값이었는지 모르겠어"). 안내를 칸 안
            글자로만 두면 적는 순간 사라진다. 이름표는 칸 **위에** 늘 남기고, 칸 안에는 예시만 둔다.
          */}
          <Section title="점수" hint="안 본 항목은 비워 두세요 · 소음은 조용할수록 높게" first>
            {items.map((item) => (
              <div key={item.key} style={rowStyle}>
                <span style={rowLabelStyle}>{item.label}</span>
                <span style={starRowStyle}>
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      style={draft[item.key] >= score ? starOnStyle : starOffStyle}
                      onClick={() => setScore(item.key, score)}
                      aria-label={`${item.label} ${score}점`}
                      title={draft[item.key] === score ? "다시 누르면 지웁니다" : `${score}점`}
                    >
                      ★
                    </button>
                  ))}
                </span>
              </div>
            ))}
          </Section>

          <Section title="방문">
            <VisitDateField
              value={draft.visit_date}
              onChange={(visitDate) => setDraft((prev) => ({ ...prev, visit_date: visitDate }))}
            />
            <Field label="한 줄평" count={`${draft.remark.length}/300`}>
              <textarea
                style={remarkStyle}
                value={draft.remark}
                maxLength={300}
                rows={2}
                placeholder="예: 주차 빡빡함, 초등학교 길 건너"
                onChange={(event) => setDraft((prev) => ({ ...prev, remark: event.target.value }))}
              />
            </Field>
          </Section>

          {/*
            호가와 중개사(2026-12-16). 실거래가는 이미 지나간 값이고, 지금 살 수 있는 값은
            현장에서 듣는 호가다. **칸이 없으면 이 영역만 사라진다.**
          */}
          {askingReady && (
            <Section
              title={listingMax > 1 ? "본 매물 · 호가" : "호가 · 중개사"}
              hint={listingMax > 1 ? `오늘 본 매물을 ${listingMax}개까지 적어 둡니다` : "오늘 들은 값을 적어 둡니다"}
            >
              {/*
                **이전 가격 보기**(2026-12-16 사용자 요청). 호가를 적다가 그 단지가 예전에
                얼마에 팔렸는지 보려면 창을 닫고 왼쪽 패널로 가야 했다 — 적던 것을 두고 떠나는
                일이라 이 창 위에 같은 거래 내역을 띄운다(`PriceHistory`). 매물이 여러 개가 되며
                카드마다 두지 않고 영역 맨 위에 하나만 둔다(2026-12-17).
              */}
              <div style={listingToolRowStyle}>
                <button
                  type="button"
                  style={historyButtonStyle}
                  onClick={() => setPriceOpen(true)}
                  title="이 단지의 매매 · 전월세 거래 내역을 봅니다"
                >
                  <span aria-hidden="true">📈</span>
                  이전 가격 보기
                </button>
              </div>
              {/*
                매물 한 개 = 카드 한 장(2026-12-17 사용자 요청: "한 단지에 매물 여러 개 적기").
                현장에서는 한 단지에서 동 · 층 · 중개사가 다른 매물을 여러 개 본다.
              */}
              {draft.listings.map((one, index) => (
                <ListingCard
                  key={one.key}
                  listing={one}
                  index={index}
                  multi={listingMax > 1}
                  saved={savedListingFor(row, draft.listings, one)}
                  canDrop={draft.listings.length > 1 || listingFilled(one)}
                  onChange={(field, value) =>
                    setDraft((prev) => ({
                      ...prev,
                      listings: prev.listings.map((x) => (x.key === one.key ? { ...x, [field]: value } : x)),
                    }))
                  }
                  onDrop={() =>
                    setDraft((prev) => {
                      const rest = prev.listings.filter((x) => x.key !== one.key);
                      return { ...prev, listings: rest.length ? rest : [blankListing()] };
                    })
                  }
                />
              ))}
              {listingMax > 1 && draft.listings.length < listingMax && (
                <button
                  type="button"
                  style={addListingStyle}
                  onClick={() => setDraft((prev) => ({ ...prev, listings: [...prev.listings, blankListing()] }))}
                >
                  + 매물 추가 ({draft.listings.length}/{listingMax})
                </button>
              )}
            </Section>
          )}

          {/*
            사진·동영상(2026-12-01). 표가 없으면 이 영역만 사라진다.
            **올리기는 바로 보낸다**(저장 단추를 기다리지 않는다) — 점수는 고치다 말 수 있지만
            파일은 "골랐다 = 올리겠다" 라서, 저장을 눌러야 올라가면 고른 뒤 닫았을 때 사라진다.
          */}
          {fileReady && (
            <Section title="사진 · 동영상" hint={`사진 ${PHOTO_MAX_MB}MB · 동영상 ${VIDEO_MAX_MB}MB까지`}>

              {files.length > 0 && (
                <div style={thumbRowStyle}>
                  {photos.concat(videos).map((file) => (
                    <FileThumb
                      key={file.file_id}
                      aptSeq={aptSeq}
                      file={file}
                      onDrop={dropFile}
                      onOpen={() => setViewing(file)}
                    />
                  ))}
                </div>
              )}

              <div style={fileActionStyle}>
                <button
                  type="button"
                  style={fileButtonStyle}
                  disabled={busyFile || photos.length >= 10}
                  onClick={() => photoInputRef.current && photoInputRef.current.click()}
                >
                  사진 추가 ({photos.length}/10)
                </button>
                <button
                  type="button"
                  style={fileButtonStyle}
                  disabled={busyFile || videos.length >= 2}
                  onClick={() => videoInputRef.current && videoInputRef.current.click()}
                >
                  동영상 추가 ({videos.length}/2)
                </button>
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                style={{ display: "none" }}
                onChange={pickFile("PHOTO")}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm"
                style={{ display: "none" }}
                onChange={pickFile("VIDEO")}
              />
              {busyFile && <p style={busyStyle}>올리는 중…</p>}
            </Section>
          )}

              </div>

              <div style={sheetFootStyle}>
          {error && <p style={errorStyle}>{error}</p>}

          {confirmDrop ? (
            <div style={confirmStyle}>
              점수·한 줄평과 <b>사진 {files.length}개</b>가 함께 지워집니다.
              <div style={actionRowStyle}>
                <span style={{ flex: 1 }} />
                <button type="button" style={cancelStyle} onClick={() => setConfirmDrop(false)}>
                  그대로 두기
                </button>
                <button type="button" style={removeStyle} onClick={remove} disabled={saving}>
                  지우기
                </button>
              </div>
            </div>
          ) : (
            <div style={actionRowStyle}>
              {(row || files.length > 0) && (
                <button
                  type="button"
                  style={removeStyle}
                  onClick={() => setConfirmDrop(true)}
                  disabled={saving}
                >
                  지우기
                </button>
              )}
              <span style={{ flex: 1 }} />
              {/*
                **보고서는 지우기와 닫기 사이**에 둔다. 다 적고 나서 누르는 것이라
                저장 옆이 맞지만, 저장과 나란히 두면 어느 쪽이 "끝내는" 단추인지 헷갈린다.
              */}
              <button
                type="button"
                style={cancelStyle}
                onClick={makeReport}
                disabled={saving || reporting}
                title="인쇄하거나 PDF 로 저장할 수 있는 한 장을 만듭니다"
              >
                {reporting ? "만드는 중…" : "보고서"}
              </button>
              {/*
                링크로 공유(2026-12-30). 링크는 **저장한 기록**을 보여 주므로 저장된 기록이 있을 때만 둔다
                — 적다 만 값을 링크로 보낸 줄 알면 받은 사람이 다른 것을 본다.
              */}
              {shareReady && row && (
                <ShareLinkButton
                  items={[
                    {
                      apt_seq: aptSeq,
                      property_type: propertyType || "apt",
                      apt_nm: complex && complex.aptNm,
                      sgg_nm: complex && complex.sggNm,
                      umd_nm: complex && complex.umdNm,
                      jibun: complex && complex.jibun,
                      build_year: complex && complex.buildYear,
                    },
                  ]}
                  label="링크 공유"
                  style={cancelStyle}
                  onError={setError}
                />
              )}
              <button type="button" style={cancelStyle} onClick={() => setOpen(false)} disabled={saving}>
                닫기
              </button>
              <button type="button" style={saveStyle} onClick={submit} disabled={saving}>
                {saving ? "저장 중…" : "저장"}
              </button>
            </div>
              )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {viewing && (
        <FileViewer
          aptSeq={aptSeq}
          file={viewing}
          /* 설명 칸이 없는 DB 에서는 입력칸을 그리지 않는다 */
          canCaption={extraReady}
          onCaption={saveCaption}
          onClose={() => setViewing(null)}
        />
      )}

      {open && priceOpen && (
        <PriceHistory
          propertyType={propertyType}
          aptSeq={aptSeq}
          complex={complex}
          askingPyeong={(draft.listings.find((x) => x.asking_pyeong) || {}).asking_pyeong || ""}
          onClose={() => setPriceOpen(false)}
        />
      )}
    </div>
  );
}

/*
  창 안의 묶음(2026-12-16). 제목 + 짧은 안내 한 줄 + 내용이다. 묶음 사이에는 가는 선을 그어
  "어디까지가 점수이고 어디부터가 호가인지" 가 한눈에 갈리게 한다(첫 묶음은 선 없음).
*/
function Section({ title, hint, first, children }) {
  return (
    <section style={first ? sectionFirstStyle : sectionStyle}>
      <div style={sectionHeadStyle}>
        <span style={sectionTitleStyle}>{title}</span>
        {hint ? <span style={sectionHintStyle}>{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

/*
  이름표가 붙은 칸 하나. **이름표는 칸 위에 늘 남는다** — 칸 안 안내 글자(placeholder)는
  적는 순간 사라져 무슨 값이었는지 알 수 없다(2026-12-16 사용자 지적). `<label>` 로 감싸
  이름표를 눌러도 그 칸에 커서가 간다. 글자 수(`count`)는 이름표 오른쪽에 둔다.
*/
function Field({ label, count, style, children }) {
  return (
    <label style={style ? { ...fieldStyle, ...style } : fieldStyle}>
      <span style={fieldLabelRowStyle}>
        <span style={fieldLabelStyle}>{label}</span>
        {count ? <span style={fieldCountStyle}>{count}</span> : null}
      </span>
      {children}
    </label>
  );
}

/*
  첨부 한 개. **주소를 그대로 쓰지 않고 받아서 blob 주소를 만든다** — 내 것만 볼 수 있어야
  해서 토큰이 필요한데 `<img src>` 에는 헤더를 붙일 수 없다. 주소에 토큰을 실으면 기록에 남는다.
  만든 blob 주소는 **반드시 돌려준다**(`revokeObjectURL`) — 안 그러면 쪽지를 여닫을 때마다
  메모리에 쌓인다.
*/
function FileThumb({ aptSeq, file, onDrop, onOpen }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let made = "";
    fetchReviewFileBlob(aptSeq, file.file_id)
      .then((blob) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [aptSeq, file.file_id]);

  const isVideo = file.kind === "VIDEO";
  return (
    <div style={thumbStyle} title={`${file.file_name} · ${Math.round((file.file_size || 0) / 1024)}KB`}>
      {failed ? (
        <span style={thumbFailStyle}>못 불러옴</span>
      ) : !url ? (
        <span style={thumbFailStyle}>불러오는 중…</span>
      ) : (
        /*
          **누르면 크게 본다**(2026-12-01). 작은 칸에서는 무엇을 찍었는지 알아볼 수 없다.
          동영상도 여기서는 틀지 않고(작은 칸에서 보는 영상은 의미가 없다) 첫 화면만
          보여 준 뒤 큰 창에서 재생한다.
        */
        <button type="button" style={thumbOpenStyle} onClick={onOpen} title="크게 보기">
          {isVideo ? (
            <>
              <video src={url} style={thumbMediaStyle} preload="metadata" muted />
              <span style={playStyle}>▶</span>
            </>
          ) : (
            <img src={url} alt={file.file_name} style={thumbMediaStyle} />
          )}
        </button>
      )}
      {/* 설명이 있으면 아래에 한 줄로 깐다 — 사진이 쌓이면 "이게 어디였지" 가 된다 */}
      {file.caption && <span style={thumbCaptionStyle}>{file.caption}</span>}
      <button
        type="button"
        style={thumbDropStyle}
        onClick={() => onDrop(file.file_id)}
        aria-label="이 첨부 지우기"
        title="이 첨부 지우기"
      >
        ✕
      </button>
    </div>
  );
}

/*
  크게 보기. **화면 한가운데에 띄우려면 `document.body` 로 내보내야 한다** — 왼쪽 패널이
  접고 펴는 데 `transform` 을 쓰는데, transform 이 걸린 요소는 그 안의 `position: fixed` 를
  가두는 기준이 된다(비교 창에서 겪은 것과 같은 함정).
*/
function FileViewer({ aptSeq, file, canCaption, onCaption, onClose }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [caption, setCaption] = useState(file.caption || "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setCaption(file.caption || "");
    setSaved(false);
  }, [file.file_id, file.caption]);

  useEffect(() => {
    let alive = true;
    let made = "";
    fetchReviewFileBlob(aptSeq, file.file_id)
      .then((blob) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [aptSeq, file.file_id]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div style={viewerBackStyle} role="dialog" aria-modal="true" onClick={onClose}>
      <div style={viewerBodyStyle} onClick={(event) => event.stopPropagation()}>
        <div style={viewerHeadStyle}>
          <span style={viewerNameStyle}>{file.file_name}</span>
          <span style={viewerSizeStyle}>
            {Math.round((file.file_size || 0) / 1024 / 1024 * 10) / 10}MB
          </span>
          <button type="button" style={viewerCloseStyle} onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>
        {failed ? (
          <p style={viewerMsgStyle}>불러오지 못했습니다.</p>
        ) : !url ? (
          <p style={viewerMsgStyle}>불러오는 중…</p>
        ) : file.kind === "VIDEO" ? (
          <video src={url} style={viewerMediaStyle} controls autoPlay />
        ) : (
          <img src={url} alt={file.file_name} style={viewerMediaStyle} />
        )}
        {/*
          **설명은 크게 보는 창에서 적는다**(2026-12-02). 썸네일 아래에 칸을 두면 작은 칸이
          줄줄이 늘어서 사진을 훑기 어렵다. 여기는 그 사진을 보고 있는 자리라 적기도 쉽다.
        */}
        {canCaption && (
          <div style={captionRowStyle}>
            <input
              type="text"
              style={captionInputStyle}
              value={caption}
              maxLength={200}
              placeholder="한 줄 설명 (예: 지하주차장 입구)"
              onChange={(event) => {
                setCaption(event.target.value);
                setSaved(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              /* 글자마다 보내지 않는다 — 칸을 벗어날 때만(메모와 같은 규칙) */
              onBlur={() => {
                if ((file.caption || "") === caption.trim()) return;
                setSaving(true);
                onCaption(file.file_id, caption.trim())
                  .then(() => setSaved(true))
                  .catch(() => setSaved(false))
                  .finally(() => setSaving(false));
              }}
            />
            <span style={captionHintStyle}>
              {saving ? "저장 중…" : saved ? "저장했습니다" : "칸을 벗어나면 저장됩니다"}
            </span>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

/**
 * 창의 매물에 맞는 **저장된 매물**. 서버의 실거래 비교는 저장된 값으로 계산되므로, 호가 ·
 * 평형이 같을 때만 그 비교를 쓴다 — 고친 값 옆에 옛 비교가 붙으면 틀린 숫자가 된다.
 * 저장된 매물 번호로 찾는다 — 위 매물을 지우면 순번이 당겨져 다른 매물과 견주게 된다.
 * 번호가 없으면(매물 표가 없을 때의 한 개) 같은 자리의 것과 견준다.
 */
function savedListingFor(row, draftListings, one) {
  const saved = listingsOf(row);
  const index = draftListings.indexOf(one);
  const match =
    one.listing_id != null
      ? saved.find((x) => x.listing_id === one.listing_id)
      : index >= 0 && saved[index] && saved[index].listing_id == null
        ? saved[index]
        : null;
  if (!match || match.asking_price == null) return null;
  const savedPyeong = match.asking_pyeong != null ? String(match.asking_pyeong) : "";
  return String(match.asking_price) === one.asking_price && savedPyeong === one.asking_pyeong ? match : null;
}

/**
 * 매물 카드 한 장(2026-12-17). 호가 · 평형 · 동 · 층이 한 줄, 중개사가 한 줄, 들은 말이 한 칸이다.
 * `multi` 가 거짓이면(매물 표가 없을 때) 머리 줄 없이 예전 호가 영역과 같은 모양이다.
 */
function ListingCard({ listing, index, multi, saved, canDrop, onChange, onDrop }) {
  const set = (field) => (event) => onChange(field, event.target.value);
  const digits = (field) => (event) => onChange(field, onlyDigits(event.target.value));
  const ref = saved ? askingRef(saved) : null;
  return (
    <div style={multi ? listingCardStyle : listingPlainStyle}>
      {multi && (
        <div style={listingHeadStyle}>
          <span style={listingTitleStyle}>매물 {index + 1}</span>
          {canDrop && (
            <button type="button" style={listingDropStyle} onClick={onDrop} aria-label={`매물 ${index + 1} 지우기`}>
              지우기
            </button>
          )}
        </div>
      )}
      <div style={askingRowStyle}>
        <Field label="호가" style={askingPriceFieldStyle}>
          <span style={unitWrapStyle}>
            <input
              style={askingPriceStyle}
              value={listing.asking_price}
              inputMode="numeric"
              maxLength={9}
              placeholder="예: 152000"
              aria-label="호가 (만원)"
              onChange={digits("asking_price")}
            />
            <span style={unitStyle} aria-hidden="true">
              만원
            </span>
          </span>
        </Field>
        <Field label="평형" style={askingPyeongFieldStyle}>
          <span style={unitWrapStyle}>
            <input
              style={askingPyeongStyle}
              value={listing.asking_pyeong}
              inputMode="numeric"
              maxLength={3}
              placeholder="34"
              aria-label="호가 평형"
              onChange={digits("asking_pyeong")}
            />
            <span style={unitStyle} aria-hidden="true">
              평
            </span>
          </span>
        </Field>
        {/*
          동 · 층은 **글로 받는다** — 층을 정확히 모르고 "고층" 만 듣는 일이 흔하다. 숫자만 적으면
          표시할 때 "동" · "층" 을 붙인다(`listingPlace`). 매물 표가 없으면 저장할 칸이 없어 숨긴다.
        */}
        {multi && (
          <>
            <Field label="동" style={listingSmallFieldStyle}>
              <input
                style={askingFieldStyleFull}
                value={listing.dong}
                maxLength={20}
                placeholder="101"
                aria-label="동"
                onChange={set("dong")}
              />
            </Field>
            <Field label="층" style={listingSmallFieldStyle}>
              <input
                style={askingFieldStyleFull}
                value={listing.floor_info}
                maxLength={20}
                placeholder="12 · 고층"
                aria-label="층"
                onChange={set("floor_info")}
              />
            </Field>
          </>
        )}
      </div>
      {/*
        **적은 값을 사람이 읽는 꼴로 되비춘다.** 만원 단위로 받기 때문에 자릿수를
        하나 더 치거나 덜 치기 쉽다(1억 5천을 15000 이 아니라 150000 으로).
      */}
      {listing.asking_price ? (
        <p style={askingPreviewStyle}>
          {formatManwon(Number(listing.asking_price)) + (listing.asking_pyeong ? ` · ${listing.asking_pyeong}평` : "")}
        </p>
      ) : null}
      {/*
        **최근 실거래와 견준 줄**(2026-12-16). 서버가 저장된 값으로 계산하므로, 칸을 고친 뒤에는
        옛 계산을 보여 주지 않고 "저장하면 견줍니다" 로 바꾼다.
      */}
      {ref ? (
        <p style={{ ...askingRefStyle, color: ASKING_TONE_COLOR[ref.tone] }}>
          {ref.text}
          {ref.detail ? <span style={askingRefDetailStyle}>{ref.detail}</span> : null}
        </p>
      ) : listing.asking_price ? (
        <p style={{ ...askingRefStyle, color: colors.textFaint, fontWeight: 400 }}>
          {listing.asking_pyeong
            ? "저장하면 같은 평형의 최근 실거래와 견줍니다"
            : "평형을 적으면 최근 실거래와 견줍니다"}
        </p>
      ) : null}
      <div style={askingRowStyle}>
        <Field label="중개사무소" style={agentFieldStyle}>
          <input
            style={askingFieldStyleFull}
            value={listing.agent_nm}
            maxLength={60}
            placeholder="예: 도곡역공인"
            aria-label="중개사무소 이름"
            onChange={set("agent_nm")}
          />
        </Field>
        <Field label="연락처" style={agentFieldStyle}>
          <input
            style={askingFieldStyleFull}
            value={listing.agent_tel}
            maxLength={30}
            inputMode="tel"
            placeholder="예: 02-555-1234"
            aria-label="중개사 연락처"
            onChange={set("agent_tel")}
          />
        </Field>
      </div>
      <Field label="들은 말" count={`${listing.agent_memo.length}/300`}>
        <textarea
          style={agentMemoStyle}
          value={listing.agent_memo}
          maxLength={300}
          rows={2}
          placeholder="예: 급매라 다음 주까지, 샷시 교체함"
          onChange={set("agent_memo")}
        />
      </Field>
    </div>
  );
}

/** 저장된 기록에서 실거래 비교 칸만 꺼낸다(보고서에 함께 싣는다). */
function pickAskingRef(row) {
  const out = {};
  Object.keys(row || {}).forEach((key) => {
    if (key.startsWith("asking_ref_") || key === "asking_gap_pct") out[key] = row[key];
  });
  return out;
}

// ── 스타일 ─────────────────────────────────────────────────────────────────

const rootStyle = { position: "relative", display: "inline-flex", flexShrink: 0 };
// 버튼 줄 모양에서는 자리를 갖지 않는다 — 버튼이 줄의 한 칸을 그대로 차지한다
const toolRootStyle = { display: "contents" };

/* 아이콘 옆에 붙는 글자(임장 계획 줄에서만 쓴다) */
/*
  **아이콘에 바짝 붙인다**(2026-12-16 사용자 지적: "아이콘 사이에 거리가 너무 떨어져 있어").
  단추의 gap(0.22rem)에 여백(0.2rem)이 한 번 더 붙어 글자가 떠 보였다 — 여백을 없애고
  글자가 붙을 때만 gap 을 좁힌다(아래 `label` 분기).
*/
const labelStyle = { fontSize: "0.7rem", fontWeight: 700 };

/* 관심·메모·목표가 단추와 **같은 모양**이다(같은 줄에 서므로 달라 보이면 안 된다). */
const buttonStyle = {
  position: "relative",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "0.22rem",
  height: "26px",
  width: "28px",
  padding: 0,
  borderRadius: "999px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raised,
  color: colors.text,
  fontSize: "0.76rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const buttonOnStyle = {
  ...buttonStyle,
  background: colors.warnSoft,
  // `border` 를 통째로 다시 적는다 — `borderColor` 만 더하면 리액트가 섞였다고 경고한다
  border: `1px solid ${colors.warnLine}`,
};

const iconStyle = { fontSize: "0.86rem", lineHeight: 1 };

/** 기록이 있다는 점. 메모 단추의 점과 같은 모양이라 뜻이 바로 읽힌다. */
const dotStyle = {
  position: "absolute",
  top: "2px",
  right: "3px",
  width: "5px",
  height: "5px",
  borderRadius: "999px",
  background: colors.warn,
};

const backStyle = {
  position: "fixed",
  inset: 0,
  // 헤더(1000·1001)보다 위. 크게 보기(1100)는 이보다 더 위다.
  zIndex: 1050,
  background: "rgba(4, 9, 20, 0.62)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};

// 머리 · 몸통 · 발 세 칸 틀(sheetLayout.js). 몸통만 스크롤한다
const sheetStyle = sheetFrame({
  width: "min(720px, 94vw)",
  maxHeight: "90vh",
  boxSizing: "border-box",
  borderRadius: "14px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
});
const sheetBodyStyle = sheetBody();
// 버튼 줄(actionRowStyle)이 위 여백을 갖고 있어 발의 위 여백은 줄인다
const sheetFootStyle = { ...sheetFoot(), paddingTop: "0.2rem" };

const sheetCloseStyle = {
  marginLeft: "auto",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textFaint,
  borderRadius: "999px",
  width: "26px",
  height: "26px",
  fontSize: "0.76rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const popTitleRowStyle = { display: "flex", alignItems: "center", gap: "0.5rem" };

const popHeadStyle = {
  ...sheetHead(),
  fontSize: "0.95rem",
  fontWeight: 700,
  color: colors.text,
  display: "flex",
  flexDirection: "column",
  gap: "0.1rem",
};
const popHintStyle = { fontSize: "0.74rem", fontWeight: 400, color: colors.textFaint };

const rowStyle = { display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.1rem 0" };
const rowLabelStyle = {
  width: "5rem",
  flexShrink: 0,
  fontSize: "0.85rem",
  color: colors.textSoft,
  whiteSpace: "nowrap",
};
const starRowStyle = { display: "flex", gap: "0.05rem" };

const starBase = {
  border: "none",
  background: "transparent",
  fontFamily: "inherit",
  fontSize: "1.3rem",
  lineHeight: 1,
  padding: "0.12rem 0.12rem",
  cursor: "pointer",
};
const starOnStyle = { ...starBase, color: colors.warn };
const starOffStyle = { ...starBase, color: colors.textFaint, opacity: 0.45 };

/* 다녀온 날도 다른 칸처럼 이름표를 위에 둔다(2026-12-16) */
const dateRowStyle = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "0.25rem" };

const dateLabelStyle = { fontSize: "0.76rem", fontWeight: 600, color: colors.textSoft };

const dateWrapStyle = { width: "100%", minWidth: 0 };

const dateButtonStyle = {
  ...input,
  width: "12.4rem",
  maxWidth: "100%",
  padding: "0.35rem 0.55rem",
  fontSize: "0.85rem",
  textAlign: "left",
  cursor: "pointer",
};

const dateEmptyStyle = { ...dateButtonStyle, color: colors.textFaint };

/* 이름 옆에 두면 폰에서 7칸이 잘린다. 줄 아래로 내려 창 폭을 쓴다. */
const datePopStyle = { marginTop: "0.45rem", width: "min(340px, 100%)" };

const dateClearStyle = {
  marginTop: "0.35rem",
  padding: "0.2rem 0.55rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const remarkStyle = {
  ...input,
  width: "100%",
  padding: "0.5rem 0.6rem",
  fontSize: "0.85rem",
  resize: "vertical",
  boxSizing: "border-box",
};

/** 숫자만 남긴다 — 만원 단위 칸에 글자나 쉼표가 들어가면 서버가 거절한다. */
const onlyDigits = (text) => String(text || "").replace(/[^0-9]/g, "");

/*
  묶음(2026-12-16). 묶음끼리는 가는 선과 여백으로 가른다 — 상자를 겹겹이 두르면 창이 답답해진다.
*/
const sectionStyle = {
  marginTop: "0.85rem",
  paddingTop: "0.75rem",
  borderTop: `1px solid ${colors.line}`,
  display: "grid",
  gap: "0.5rem",
  minWidth: 0,
};
const sectionFirstStyle = { ...sectionStyle, marginTop: "0.2rem", paddingTop: 0, borderTop: "none" };
const sectionHeadStyle = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: "0.5rem",
  flexWrap: "wrap",
};
const sectionTitleStyle = { fontSize: "0.86rem", fontWeight: 700, color: colors.text };
const sectionHintStyle = { fontSize: "0.72rem", color: colors.textFaint };

/* 이름표 붙은 칸. 이름표는 칸 위에 늘 남는다 */
const fieldStyle = { display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: 0 };
const fieldLabelRowStyle = { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "0.4rem" };
const fieldLabelStyle = { fontSize: "0.76rem", fontWeight: 600, color: colors.textSoft };
const fieldCountStyle = { fontSize: "0.68rem", color: colors.textFaint, fontVariantNumeric: "tabular-nums" };

const askingRowStyle = {
  display: "flex",
  alignItems: "flex-end",
  gap: "0.5rem",
  flexWrap: "wrap",
};
const askingFieldStyle = { ...input, padding: "0.42rem 0.55rem", fontSize: "0.85rem", boxSizing: "border-box" };
const askingFieldStyleFull = { ...askingFieldStyle, width: "100%" };
/* 단위(만원 · 평)는 칸 안 오른쪽에 붙여 둔다 — 적은 뒤에도 무슨 단위인지 보인다 */
const unitWrapStyle = { position: "relative", display: "block" };
const unitStyle = {
  position: "absolute",
  right: "0.6rem",
  top: "50%",
  transform: "translateY(-50%)",
  fontSize: "0.78rem",
  color: colors.textFaint,
  pointerEvents: "none",
};
const askingPriceStyle = { ...askingFieldStyle, width: "100%", paddingRight: "2.6rem", textAlign: "right" };
const askingPyeongStyle = { ...askingFieldStyle, width: "100%", paddingRight: "1.6rem", textAlign: "right" };
const askingPriceFieldStyle = { flex: "1 1 9rem", maxWidth: "12rem" };
const askingPyeongFieldStyle = { flex: "0 0 5rem" };
const agentFieldStyle = { flex: "1 1 10rem" };
/* 호가 칸과 높이를 맞춘 버튼. 칸 줄의 아래 끝에 붙는다(askingRowStyle 의 flex-end) */
const historyButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.3rem",
  height: "2.15rem",
  padding: "0 0.75rem",
  boxSizing: "border-box",
  borderRadius: "8px",
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSoft,
  color: colors.accent,
  fontSize: "0.8rem",
  fontWeight: 600,
  fontFamily: "inherit",
  whiteSpace: "nowrap",
  cursor: "pointer",
};
const askingPreviewStyle = {
  margin: 0,
  fontSize: "0.82rem",
  fontWeight: 700,
  color: colors.accent,
  minWidth: 0,
};
/* 호가와 실거래를 견준 줄. 색은 `ASKING_TONE_COLOR` 가 정한다 */
const askingRefStyle = {
  margin: 0,
  fontSize: "0.76rem",
  fontWeight: 600,
  lineHeight: 1.45,
  overflowWrap: "anywhere",
};
const askingRefDetailStyle = {
  display: "block",
  fontSize: "0.68rem",
  fontWeight: 400,
  color: colors.textFaint,
};
/* 매물 카드(2026-12-17). 칸들이 어느 매물 것인지 보이게 테두리로 묶는다 */
const listingCardStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "0.5rem",
  padding: "0.65rem 0.7rem 0.75rem",
  borderRadius: "10px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  minWidth: 0,
};
/* 매물 표가 없을 때 — 테두리 없이 예전 호가 영역과 같은 모양 */
const listingPlainStyle = { display: "flex", flexDirection: "column", gap: "0.5rem", minWidth: 0 };
const listingHeadStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" };
const listingTitleStyle = { fontSize: "0.8rem", fontWeight: 700, color: colors.text };
const listingDropStyle = {
  border: "none",
  background: "transparent",
  color: colors.textFaint,
  fontSize: "0.76rem",
  fontFamily: "inherit",
  padding: "0.2rem 0.3rem",
  cursor: "pointer",
};
const listingSmallFieldStyle = { flex: "0 1 5.5rem", minWidth: "4.5rem" };
const listingToolRowStyle = { display: "flex", justifyContent: "flex-end" };
const addListingStyle = {
  alignSelf: "flex-start",
  padding: "0.45rem 0.8rem",
  borderRadius: "8px",
  border: `1px dashed ${colors.accentSolid}`,
  background: "transparent",
  color: colors.accent,
  fontSize: "0.8rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
};
const agentMemoStyle = {
  ...input,
  width: "100%",
  padding: "0.5rem 0.6rem",
  fontSize: "0.85rem",
  resize: "vertical",
  boxSizing: "border-box",
};


/*
  **모달이 되면서 사진을 크게 쓴다**(2026-12-01). 78×58 → 132×99 → 176×132 로 키웠는데도
  "아직도 작게 보인다" 고 하셨다 — 쪽지였을 때는 **패널 폭 420px 에 갇혀** 더 키울 수 없었다.
  가운데 모달이 되어 자리가 생겼으니 한 줄에 **200px 이상으로 세 장**을 놓고, 창이 좁으면
  두 장·한 장으로 접힌다. 자세히 볼 때는 눌러서 화면 가득 본다.
*/
const thumbRowStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
  gap: "0.45rem",
  marginBottom: "0.5rem",
};

const thumbStyle = {
  position: "relative",
  width: "100%",
  aspectRatio: "4 / 3",
  borderRadius: "8px",
  overflow: "hidden",
  background: "#000",
  border: `1px solid ${colors.line}`,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};
const thumbMediaStyle = { width: "100%", height: "100%", objectFit: "cover", display: "block" };
const thumbOpenStyle = {
  position: "relative",
  display: "block",
  width: "100%",
  height: "100%",
  padding: 0,
  border: "none",
  background: "transparent",
  cursor: "zoom-in",
};
const playStyle = {
  position: "absolute",
  left: "50%",
  top: "50%",
  transform: "translate(-50%, -50%)",
  fontSize: "1.1rem",
  color: "#fff",
  textShadow: "0 1px 6px rgba(0,0,0,0.8)",
  pointerEvents: "none",
};

const viewerBackStyle = {
  position: "fixed",
  inset: 0,
  /*
    **헤더(1000·1001)보다 위**여야 한다(2026-12-01 사용자 지적: "닫기 버튼이 헤더에 가려져서
    안 보여"). 화면을 덮는 창이므로 헤더를 가리는 것이 맞다.
  */
  zIndex: 1100,
  background: "rgba(4, 9, 20, 0.78)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1.2rem",
};
const viewerBodyStyle = {
  maxWidth: "min(1100px, 94vw)",
  maxHeight: "92vh",
  display: "flex",
  flexDirection: "column",
  gap: "0.45rem",
};
const viewerHeadStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  color: colors.text,
  fontSize: "0.82rem",
};
const viewerNameStyle = {
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const viewerSizeStyle = { color: colors.textFaint, fontSize: "0.74rem", flexShrink: 0 };
const viewerCloseStyle = {
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raised,
  color: colors.text,
  borderRadius: "999px",
  width: "28px",
  height: "28px",
  fontSize: "0.8rem",
  fontFamily: "inherit",
  cursor: "pointer",
  flexShrink: 0,
};
const viewerMediaStyle = {
  maxWidth: "100%",
  maxHeight: "84vh",
  objectFit: "contain",
  borderRadius: "10px",
  background: "#000",
  display: "block",
};
const viewerMsgStyle = { color: colors.textFaint, fontSize: "0.85rem", textAlign: "center" };

const captionRowStyle = { display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.1rem" };
const captionInputStyle = {
  ...input,
  flex: 1,
  minWidth: 0,
  padding: "0.45rem 0.6rem",
  fontSize: "0.85rem",
};
const captionHintStyle = { fontSize: "0.72rem", color: colors.textFaint, flexShrink: 0 };

const thumbCaptionStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  padding: "0.2rem 0.35rem",
  fontSize: "0.68rem",
  lineHeight: 1.3,
  color: "#fff",
  background: "rgba(4, 9, 20, 0.66)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  pointerEvents: "none",
};
const thumbFailStyle = { fontSize: "0.62rem", color: colors.textFaint, textAlign: "center" };
const thumbDropStyle = {
  position: "absolute",
  top: "1px",
  right: "1px",
  width: "16px",
  height: "16px",
  lineHeight: 1,
  borderRadius: "999px",
  border: "none",
  background: "rgba(4, 9, 20, 0.72)",
  color: "#fff",
  fontSize: "0.6rem",
  fontFamily: "inherit",
  cursor: "pointer",
  padding: 0,
};

const fileActionStyle = { display: "flex", gap: "0.3rem" };
const fileButtonStyle = {
  flex: 1,
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.textSoft,
  borderRadius: "6px",
  padding: "0.3rem 0.35rem",
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const busyStyle = { margin: "0.35rem 0 0", fontSize: "0.7rem", color: colors.textFaint };

const actionRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.3rem",
  marginTop: "0.5rem",
};

const saveStyle = { ...primaryButton, padding: "0.3rem 0.7rem", fontSize: "0.76rem" };

const cancelStyle = {
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  borderRadius: "6px",
  padding: "0.3rem 0.55rem",
  fontSize: "0.76rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const removeStyle = {
  ...cancelStyle,
  color: colors.danger,
  border: `1px solid ${colors.dangerLine}`,
};

const confirmStyle = {
  marginTop: "0.5rem",
  padding: "0.45rem 0.5rem",
  borderRadius: "8px",
  border: `1px solid ${colors.dangerLine}`,
  background: colors.dangerSoft,
  fontSize: "0.73rem",
  color: colors.textSoft,
};

const errorStyle = { margin: "0.4rem 0 0", fontSize: "0.72rem", color: colors.danger };

export default VisitReview;
