import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolButton from "./ToolButton";
import { createPortal } from "react-dom";
import {
  deletePlan,
  fetchKakaoStatus,
  fetchPlans,
  isLoggedIn,
  savePlan,
  setPlanNotify,
  startKakaoLink,
  updatePlanStatus,
} from "../api";
import { colors, ghostButton, hint, input, primaryButton } from "../theme";
import { sheetBody, sheetFoot, sheetFrame, sheetHead } from "../sheetLayout";
import DateCalendar, { describeYmd, todayYmd, toYmd } from "./DateCalendar";
import Dropdown from "./Dropdown";
import VisitReview from "./VisitReview";

/*
  임장 계획(2026-12-15).

  **왜 이 화면이 있나**: 지금까지는 다녀온 뒤에만 적을 수 있었다(임장 기록). 후보를 고르고
  나면 "이번 주말에 이 세 곳을 본다" 를 적을 자리가 없어 노트가 거기서 끊겼다.

    후보 고르기 → 담기 → 기다리기 → [임장 계획하기] → 가 보기 → 비교 → 정하기
                                      ↑ 이 화면이 채우는 칸

  **목록 순서는 서버가 정한다**(가까운 날 먼저). 화면에서 다시 정렬하지 않는다 — 두 곳에
  같은 규칙을 두면 언젠가 어긋난다.
*/

/*
  오늘 날짜는 **달력 쪽 한 곳**에만 둔다(`DateCalendar.toYmd`). 두 벌을 두면 한쪽만
  UTC 로 고쳐져 한국 시간으로 어제가 되는 일이 생긴다. 쓰던 곳들을 위해 다시 내보낸다.
*/
export { todayYmd };

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 날짜를 사람이 읽는 꼴로. **오늘·내일은 글자로 적는다** — 현장에서 보는 화면이라
 * "2026-12-15" 보다 "오늘" 이 먼저 읽힌다.
 */
export function formatPlanDate(ymd) {
  if (!ymd) return "";
  const today = todayYmd();
  if (ymd === today) return "오늘";
  const date = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(date.getTime())) return ymd;
  const diff = Math.round((date - new Date(`${today}T00:00:00`)) / 86400000);
  if (diff === 1) return "내일";
  if (diff === 2) return "모레";
  const week = WEEKDAYS[date.getDay()];
  return `${date.getMonth() + 1}.${date.getDate()}(${week})`;
}

/** 지난 날인지 — 지난 계획은 조용히 가라앉힌다(지우지는 않는다). */
function isPast(ymd) {
  return Boolean(ymd) && ymd < todayYmd();
}

const STATUS_LABEL = { PLANNED: "갈 예정", DONE: "다녀옴", CANCELED: "취소" };

/**
 * 임장 계획 목록.
 *
 * @param compact 지도 왼쪽 패널처럼 좁은 자리에 넣을 때. 설명 줄을 줄인다
 * @param onlyUpcoming 오늘부터만 받는다(폰의 "오늘 갈 곳")
 */
function VisitPlans({
  planReady,
  /* 점수 창을 **이 화면에서** 띄우므로 상세 화면과 같은 준비 상태가 필요하다 */
  reviewReady,
  fileReady,
  extraReady,
  askingReady,
  reloadKey,
  compact = false,
  onlyUpcoming = false,
  onSelectComplex,
  onChanged,
  /*
    같은 날 동선 보기(2026-12-16). 받으면 그날 두 곳 이상인 날짜 위에 "동선 보기" 줄이
    생긴다. 지도에 그리는 일은 받는 쪽(App)이 한다.
  */
  onShowRoute,
}) {
  const [items, setItems] = useState([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [kakao, setKakao] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /*
    고치기 창은 **목록이 하나만** 들고 있는다(2026-12-16 사용자 요청: "임장계획을 수정하는
    기능이 없어"). 줄마다 창을 하나씩 만들면 계획이 스무 개일 때 창도 스무 개가 그려진다.
  */
  const [editing, setEditing] = useState(null);
  const loggedIn = isLoggedIn();
  const kakaoReady = Boolean(kakao && kakao.ready && kakao.visit_notify_ready);

  const load = useCallback(() => {
    if (!planReady || !loggedIn) return;
    setLoading(true);
    setError("");
    fetchPlans(onlyUpcoming ? { from: todayYmd(), status: "PLANNED" } : {})
      .then((data) => setItems((data && data.items) || []))
      .catch((e) => setError(e.message || "계획을 불러오지 못했습니다."))
      .finally(() => setLoading(false));
  }, [planReady, loggedIn, onlyUpcoming]);

  useEffect(load, [load, reloadKey]);

  useEffect(() => {
    if (!loggedIn) return undefined;
    let alive = true;
    fetchKakaoStatus()
      .then((data) => {
        if (alive) setKakao(data || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [loggedIn, reloadKey]);

  /*
    **갈 예정과 지난 것을 나눈다.** 한 줄로 이어 놓으면 다녀온 계획이 쌓일수록 "다음에
    어디 가지" 가 아래로 밀린다 — 이 화면을 여는 까닭이 그것이다.
  */
  const [upcoming, past] = useMemo(() => {
    const live = [];
    const old = [];
    items.forEach((row) => {
      if (row.plan_status === "PLANNED" && !isPast(row.plan_date)) live.push(row);
      else old.push(row);
    });
    return [live, old];
  }, [items]);

  /*
    다녀옴·취소·되돌림·지우기는 그 줄만 바꾼다. 목록을 다시 받으면 "불러오는 중" 이
    위에 생겼다가 사라져 일정이 위아래로 움직인다. 위 숫자만 onChanged 로 다시 센다.
  */
  const replaceItems = (next, promise) => {
    setError("");
    let previous = [];
    setItems((prev) => {
      previous = prev;
      return next(prev);
    });
    promise
      .then(() => {
        if (!onChanged) return;
        const live = itemsRef.current.filter(
          (row) => row.plan_status === "PLANNED" && !isPast(row.plan_date)
        ).length;
        onChanged(live);
      })
      .catch((e) => {
        setItems(previous);
        setError(e.message || "바꾸지 못했습니다.");
      });
  };

  const changeStatus = (row, status) =>
    replaceItems(
      (prev) =>
        prev.map((item) =>
          item.plan_id === row.plan_id ? { ...item, plan_status: status } : item
        ),
      updatePlanStatus(row.plan_id, status)
    );

  const removePlan = (row) =>
    replaceItems(
      (prev) => prev.filter((item) => item.plan_id !== row.plan_id),
      deletePlan(row.plan_id)
    );

  /*
    알림만 바꿀 때는 목록을 다시 받지 않는다. 받으면 "불러오는 중" 이 위에 생겼다가
    사라져 일정이 위아래로 움직인다. 갈 예정 개수도 그대로라 위 요약도 다시 세지 않는다.
  */
  const toggleNotify = (row) => {
    const next = row.notify_kakao !== true;
    if (next && kakao && !kakao.linked) {
      setError("");
      startKakaoLink().catch((e) =>
        setError(e.message || "카카오 연결을 시작하지 못했습니다.")
      );
      return;
    }
    setError("");
    setItems((prev) =>
      prev.map((item) =>
        item.plan_id === row.plan_id ? { ...item, notify_kakao: next } : item
      )
    );
    setPlanNotify(row.plan_id, next).catch((e) => {
      setItems((prev) =>
        prev.map((item) =>
          item.plan_id === row.plan_id
            ? { ...item, notify_kakao: row.notify_kakao === true }
            : item
        )
      );
      setError(e.message || "바꾸지 못했습니다.");
    });
  };

  /*
    줄마다 **그 단지의 점수 창**을 만들어 넘긴다. 이 조각은 단추와 창을 함께 들고 있어
    (창은 `createPortal` 로 화면 가운데에 뜬다) 계획 목록을 떠나지 않고 적을 수 있다.
    준비되지 않았으면(표가 없거나 로그인 전) **그 단추만 빠진다.**
  */
  const renderReview = (row) =>
    reviewReady ? (
      <VisitReview
        propertyType={row.property_type || "apt"}
        aptSeq={row.apt_seq}
        reviewReady={reviewReady}
        fileReady={fileReady}
        extraReady={extraReady}
      askingReady={askingReady}
        /* 기록을 저장하면 그날 계획이 다녀옴으로 바뀌므로 **목록을 다시 읽는다** */
        onChanged={load}
        complex={{ aptNm: row.apt_nm, umdNm: row.umd_nm }}
        /* 옆이 모두 글자 단추라 아이콘만 두면 무엇인지 알기 어렵다 */
        label="임장 기록하기"
      />
    ) : null;

  if (!planReady || !loggedIn) return null;

  return (
    <div>
      {error && <div style={errorStyle}>{error}</div>}
      {loading && items.length === 0 && <div style={hint}>불러오는 중…</div>}

      {upcoming.length === 0 && past.length === 0 && !loading && (
        <p style={emptyStyle}>
          아직 정해 둔 일정이 없습니다. 단지를 열고 임장 계획을 세워 보세요.
        </p>
      )}

      {upcoming.length > 0 && (
        <ul style={listStyle}>
          {upcoming.map((row, idx) => {
            /*
              **같은 날 두 곳 이상이면 그 날 첫 줄 위에 동선 줄을 둔다**(2026-12-16).
              목록이 이미 날짜 순이라 앞 줄과 날짜가 다를 때가 그 날의 첫 줄이다.
            */
            const first = idx === 0 || upcoming[idx - 1].plan_date !== row.plan_date;
            const sameDay = first ? upcoming.filter((item) => item.plan_date === row.plan_date) : null;
            return (
            <React.Fragment key={row.plan_id}>
            {first && onShowRoute && sameDay.length >= 2 && (
              <li style={routeBarStyle}>
                <span style={routeBarTextStyle}>
                  <b style={routeBarDateStyle}>{formatPlanDate(row.plan_date)}</b>
                  {sameDay.length}곳을 봅니다
                </span>
                <button
                  type="button"
                  style={routeButtonStyle}
                  onClick={() => onShowRoute({ date: row.plan_date, rows: sameDay })}
                  title="그날 갈 단지를 지도에 순서대로 잇습니다"
                >
                  <span aria-hidden="true">🗺️</span>
                  동선 보기
                </button>
              </li>
            )}
            <PlanRow
              key={row.plan_id}
              row={row}
              compact={compact}
              notify={
                kakaoReady
                  ? {
                      on: row.notify_kakao === true,
                      toggle: () => toggleNotify(row),
                    }
                  : null
              }
              onOpen={onSelectComplex ? () => onSelectComplex(row) : null}
              onEdit={() => setEditing(row)}
              review={renderReview(row)}
              onDone={() => changeStatus(row, "DONE")}
              onCancel={() => changeStatus(row, "CANCELED")}
              onDelete={() => removePlan(row)}
            />
            </React.Fragment>
            );
          })}
        </ul>
      )}

      {/*
        **고치기 창**(2026-12-16). 단지 상세의 📅 와 같은 폼을 쓴다 — 적는 자리가 둘로
        갈리면 한쪽에만 칸이 생긴다. 저장하면 목록을 다시 읽는다(날짜를 옮기면 갈 예정과
        지난 일정 사이를 오가므로 그 줄만 바꿔서는 맞지 않는다).
      */}
      {editing &&
        createPortal(
          <div
            style={backStyle}
            role="dialog"
            aria-modal="true"
            aria-label="임장 계획 고치기"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setEditing(null);
            }}
          >
            <div style={sheetStyle}>
              <div style={sheetTopStyle}>
              <div style={sheetHeadStyle}>
                <span style={sheetIconStyle} aria-hidden="true">
                  📅
                </span>
                임장 계획 고치기
                <button
                  type="button"
                  style={sheetCloseStyle}
                  onClick={() => setEditing(null)}
                  aria-label="닫기"
                >
                  ✕
                </button>
              </div>
              <p style={sheetHintStyle}>
                {editing.apt_nm || editing.apt_seq}
                {editing.umd_nm ? ` · ${editing.umd_nm}` : ""} — 날짜를 바꾸면 그날로 옮깁니다.
              </p>
              </div>
              <PlanForm
                aptSeq={editing.apt_seq}
                propertyType={editing.property_type || "apt"}
                initial={editing}
                onSaved={load}
                onClose={() => setEditing(null)}
              />
            </div>
          </div>,
          document.body,
        )}

      {!onlyUpcoming && past.length > 0 && (
        <>
          <p style={pastHeadStyle}>지난 일정 {past.length}</p>
          <ul style={listStyle}>
            {past.map((row) => (
              <PlanRow
                key={row.plan_id}
                row={row}
                compact={compact}
                dim
                onOpen={onSelectComplex ? () => onSelectComplex(row) : null}
                onEdit={() => setEditing(row)}
                review={renderReview(row)}
                onDone={
                  row.plan_status === "PLANNED"
                    ? () => changeStatus(row, "DONE")
                    : null
                }
                onRestore={
                  row.plan_status === "PLANNED"
                    ? null
                    : () => changeStatus(row, "PLANNED")
                }
                onDelete={() => removePlan(row)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function PlanRow({
  row,
  compact,
  dim,
  notify,
  onOpen,
  onEdit,
  review,
  onDone,
  onCancel,
  onRestore,
  onDelete,
}) {
  const name = row.apt_nm || row.apt_seq;
  const when = formatPlanDate(row.plan_date);
  return (
    <li style={dim ? rowDimStyle : rowStyle}>
      {/*
        **한 줄에 다 넣지 않는다**(2026-12-15 사용자 지정). 언제 · 어디 · 무엇을 할지가
        한 줄에 늘어서면 단추가 이름을 밀어낸다. 위는 그 계획이 무엇인지, 아래는 할 수
        있는 일이다.
      */}
      <span style={headStyle}>
        <span style={dim ? whenDimStyle : whenStyle}>
          {when}
          {row.plan_time && <b style={timeStyle}>{row.plan_time}</b>}
        </span>
        <button
          type="button"
          style={nameStyle}
          onClick={onOpen || undefined}
          disabled={!onOpen}
          title={onOpen ? `${name} 열기` : name}
        >
          {name}
          {row.umd_nm && <span style={umdStyle}>{row.umd_nm}</span>}
        </button>
        {row.plan_status !== "PLANNED" && (
          <span style={row.plan_status === "DONE" ? doneTagStyle : cancelTagStyle}>
            {STATUS_LABEL[row.plan_status]}
          </span>
        )}
        {/* 가기 전에 적어 둔 것. 좁은 자리에서는 줄이 길어지므로 접는다 */}
      </span>

      {/*
        **임장 포인트는 단지 이름 바로 아래 한 줄로 둔다**(2026-12-15 사용자 지정:
        "뜬금없는 위치에 나온다"). 단추 사이에 끼우면 **어느 단추에 딸린 글인지** 로
        읽힌다. 이 글은 그 계획이 무엇인지에 딸린 것이라 **위 칸(언제 · 어디) 쪽**에
        붙는다. 적어 둔 글이므로 **테두리는 두르지 않는다.**
      */}
      {!compact && row.memo && (
        <span style={memoStyle}>
          <b style={memoTagStyle}>임장 포인트</b>
          {/* 이름과 적어 둔 글 사이를 가운뎃점으로 끊는다 — 붙여 두면 한 문장으로 읽힌다 */}
          <span style={memoDotStyle}>·</span>
          {row.memo}
        </span>
      )}

      <span style={actionsStyle}>
        {/*
          **왼쪽은 하는 일, 오른쪽은 정리다**(2026-12-15 사용자 지정). 가서 보고 적는 일과
          계획을 접거나 지우는 일을 섞어 두면 어느 것이 되돌릴 수 없는 일인지 알 수 없다.

          **이동과 기록도 가른다.** 이동은 지도에서 그 단지를 보는 것이고, 기록은 가 보고
          느낀 점을 적는 것이다. 기록 창은 **이 자리에서** 뜬다(단지로 가지 않는다).
        */}
        <span style={actionGroupStyle}>
          {onOpen && (
            <button type="button" style={miniStyle} onClick={onOpen} title="지도에서 이 단지를 봅니다">
              <span style={miniIconStyle} aria-hidden="true">
                📍
              </span>
              해당 단지로 이동
            </button>
          )}
          {/*
            **고치기는 하는 일 쪽에 둔다**(2026-12-16). 날짜 · 시간 · 임장 포인트를 바꾸는
            일이라 지우는 일과 섞이면 되돌릴 수 없는 일처럼 보인다.
          */}
          {onEdit && (
            <button type="button" style={miniStyle} onClick={onEdit} title="날짜 · 시간 · 임장 포인트를 고칩니다">
              <span style={miniIconStyle} aria-hidden="true">
                ✏️
              </span>
              수정
            </button>
          )}
          {review}
          {onDone && (
            <button type="button" style={doneButtonStyle} onClick={onDone} title="다녀온 것으로 표시합니다">
              다녀옴
            </button>
          )}
          {onRestore && (
            <button type="button" style={miniStyle} onClick={onRestore} title="갈 예정으로 되돌립니다">
              되돌림
            </button>
          )}
          {/*
            **알림은 같은 줄에 알약으로 둔다**(2026-12-15). 줄마다 가로로 꽉 찬 띠를 하나씩
            더 두니 계획이 셋만 돼도 화면이 띠로 덮였다. 켜고 끄는 단추라 다른 단추와 같은
            자리에 있는 것이 맞다.
          */}
          {notify && (
            <button
              type="button"
              style={notify.on ? notifyOnStyle : notifyOffStyle}
              aria-pressed={notify.on}
              title={notify.on ? "임장 날 카카오톡으로 알려 드립니다" : "누르면 알림을 켭니다"}
              onClick={notify.toggle}
            >
              {notify.on ? "🔔 카카오톡 알림 켜짐" : "🔕 카카오톡 알림 꺼짐"}
            </button>
          )}
        </span>
        <span style={actionGroupEndStyle}>
          {/*
            **취소와 삭제는 다른 일이다**(2026-12-15 사용자 지적: "취소하고 x하고 왜 둘 다
            있는지 모르겠어"). 취소는 **못 간 날로 남기는 것**이고(지난 일정에 남아 되돌릴
            수 있다), 삭제는 **그 계획을 아예 없애는 것**이다. ✕ 로 두면 무엇을 지우는지
            보이지 않아 글자로 적는다.
          */}
          {onCancel && (
            <button
              type="button"
              style={quietStyle}
              onClick={onCancel}
              title="못 가게 됐을 때 — 지난 일정에 남고 되돌릴 수 있습니다"
            >
              일정 취소
            </button>
          )}
          <button
            type="button"
            style={deleteStyle}
            onClick={onDelete}
            title="이 계획을 아예 지웁니다 (되돌릴 수 없습니다)"
          >
            삭제
          </button>
        </span>
      </span>

    </li>
  );
}

/**
 * 임장 계획하기 — 단지 상세에서 쓰는 폼.
 *
 * <p>날짜는 <b>필수</b>다(날짜 없는 계획은 관심 단지와 다를 것이 없다). 시간·메모는 선택.
 *
 * <p><b>달력을 직접 그린다</b>(2026-12-15 사용자 요청). `<input type="date">` 의 달력은
 * 브라우저가 그리는 창이라 색을 바꿀 수 없어 우리 화면만 딥 네이비이고 그 창만 흰 바탕이었다.
 * 달력이 늘 펼쳐져 있어 <b>창 높이도 함께 해결</b>된다(종전에는 입력칸 두 줄뿐이라 납작했다).
 */
export function PlanForm({ aptSeq, propertyType = "apt", initial, onSaved, onClose }) {
  const [date, setDate] = useState((initial && initial.plan_date) || todayYmd());
  const [time, setTime] = useState((initial && initial.plan_time) || "");
  const [memo, setMemo] = useState((initial && initial.memo) || "");
  const [kakao, setKakao] = useState(null);
  const [notifyKakao, setNotifyKakao] = useState(initial && initial.notify_kakao === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const notifyTouched = useRef(false);

  /*
    칸이 없거나 카카오 키가 없으면 줄을 그리지 않는다. 눌러도 안 되는 버튼을 두지 않기
    위해서다. 새 계획은 연결돼 있으면 알림을 켠 채로 연다. 이미 저장한 계획은 그때 켠
    값 그대로다. 상태를 받기 전에 끈 경우는 다시 켜지 않는다.
  */
  useEffect(() => {
    let alive = true;
    fetchKakaoStatus()
      .then((data) => {
        if (!alive || !data) return;
        setKakao(data);
        const fresh = !(initial && initial.plan_id);
        if (
          !notifyTouched.current &&
          fresh &&
          data.ready &&
          data.visit_notify_ready &&
          data.linked
        ) {
          setNotifyKakao(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [initial]);

  const kakaoReady = Boolean(kakao && kakao.ready && kakao.visit_notify_ready);

  const submit = (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const body = { plan_date: date, plan_time: time || null, memo };
    /*
      **고치는 중이면 그 계획의 번호를 함께 보낸다**(2026-12-16). 저장은 (사람 · 단지 ·
      날짜)로 덮어쓰므로 날짜를 바꾸면 새 계획이 생기고 옛 날짜가 그대로 남는다 — 고쳤는데
      계획이 둘로 보인다. 번호를 받은 서버가 옛 날짜의 계획을 지운다.

      **상태도 함께 보낸다.** 안 보내면 갈 예정으로 되돌아가, 다녀온 계획의 메모만
      고쳐도 다녀옴 표시가 풀린다.
    */
    if (initial && initial.plan_id) {
      body.from_plan_id = initial.plan_id;
      if (initial.plan_status) body.plan_status = initial.plan_status;
    }
    if (kakaoReady && kakao.linked) {
      body.notify_kakao = notifyKakao;
    }
    savePlan(aptSeq, body, propertyType)
      .then((saved) => {
        if (onSaved) onSaved(saved);
        if (onClose) onClose();
      })
      .catch((e) => setError(e.message || "저장하지 못했습니다."))
      .finally(() => setSaving(false));
  };

  return (
    <form style={formStyle} onSubmit={submit}>
      {/* 이 칸만 스크롤한다 — 창 머리와 저장 · 닫기 줄은 늘 보인다(sheetLayout.js) */}
      <div style={formBodyStyle}>
      {/*
        고른 날을 글로 한 번 더 적는다. 달력에서 파랗게 칠한 칸만으로는 어느 달을 보고
        있는지 놓치기 쉽다.
      */}
      <div style={pickedStyle}>
        <span style={pickedDateStyle}>{describeYmd(date)}</span>
        <span style={pickedWhenStyle}>{formatPlanDate(date)}</span>
        {/*
          **시간 고르개를 달력 위에 둔다.** 목록이 아래로 펼쳐지는데 아래쪽에 두면
          창(세로 스크롤 상자) 밖으로 나가 잘린다. 여기서는 달력 위로 덮여 다 보인다.
        */}
        <span style={timeWrapStyle}>
          <Dropdown
            options={TIME_OPTIONS}
            value={time}
            onChange={setTime}
            tone="dark"
            ariaLabel="가 볼 시간"
            /*
              **`flex` 를 줘야 칸을 가득 채운다**(2026-12-15 사용자 지적: "시간 칸이 오른쪽에
              붙어 있는 게 아니라 가운데 덩그러니 있다"). 어두운 변형은 헤더의 홀로 선
              알약을 위해 `width: auto` 라 글자 폭만큼만 그려져, 오른쪽에 빈 자리가 남아
              메모칸·저장 단추와 오른쪽 끝이 맞지 않았다.
            */
            style={{ flex: 1 }}
          />
        </span>
      </div>

      <div style={quickWrapStyle}>
        {quickDates().map((item) => (
          <button
            key={item.label}
            type="button"
            style={date === item.ymd ? quickOnStyle : quickStyle}
            onClick={() => setDate(item.ymd)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <DateCalendar value={date} onChange={setDate} />

      {/*
        **임장 포인트** — 가기 전에 "이것만은 보고 오자" 를 적어 두는 칸이다(2026-12-15
        사용자 지정, 종전 이름 "가서 볼 것"). 다녀온 느낌은 임장 기록에 적는다 — 여기에
        또 두면 어디에 적었는지 헷갈린다.
      */}
      <label style={fieldStyle}>
        <span style={fieldLabelStyle}>임장 포인트 (선택)</span>
        <input
          type="text"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          style={inputStyle}
          placeholder="관리사무소에 주차 물어보기"
          maxLength={300}
        />
      </label>
      {kakaoReady &&
        (kakao.linked ? (
          <label style={kakaoRowStyle}>
            <input
              type="checkbox"
              checked={notifyKakao}
              onChange={(e) => {
                notifyTouched.current = true;
                setNotifyKakao(e.target.checked);
              }}
              style={{ marginTop: "0.15rem", accentColor: colors.teal }}
            />
            <span>
              임장 날 카카오톡으로 알려 주세요
              <span style={kakaoHintStyle}>
                {time
                  ? `그날 ${time}쯤 나와의 채팅으로 한 번 보냅니다.`
                  : "시간이 없으면 그날 한 번 나와의 채팅으로 보냅니다."}
              </span>
            </span>
          </label>
        ) : (
          <button
            type="button"
            style={kakaoLinkStyle}
            onClick={() => {
              setError("");
              startKakaoLink().catch((e) =>
                setError(e.message || "카카오 연결을 시작하지 못했습니다.")
              );
            }}
          >
            카카오톡으로도 받기
          </button>
        ))}
      </div>
      <div style={formFootStyle}>
      {error && <div style={errorStyle}>{error}</div>}
      <div style={formActionsStyle}>
        {onClose && (
          <button type="button" style={ghostButton} onClick={onClose}>
            닫기
          </button>
        )}
        <button type="submit" style={primaryButton} disabled={saving}>
          {saving ? "저장 중…" : "일정 저장"}
        </button>
      </div>
      </div>
    </form>
  );
}

/*
  30분 단위 06:00 ~ 22:30. 새벽·한밤 임장은 없다.

  **`<select>` 를 쓰지 않는다**(저장소 규칙, 2026-10-28). `<select>` 가 펼치는 목록은
  운영체제가 그려 윈도우 기본 회색 네모로 뜬다 — 달력을 직접 그린 것과 **같은 이유**다.
  맨 앞은 "시간 미정"(빈 값)이다. 시간은 선택이고, 고른 뒤 무르는 길도 있어야 한다.
*/
const TIME_OPTIONS = (() => {
  const options = [{ value: "", label: "시간 미정" }];
  for (let minutes = 6 * 60; minutes <= 22 * 60 + 30; minutes += 30) {
    const label = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
      minutes % 60,
    ).padStart(2, "0")}`;
    options.push({ value: label, label });
  }
  return options;
})();

/** 자주 고르는 날 세 가지. 달력을 넘기지 않고 한 번에 고르게 한다. */
function quickDates() {
  const base = new Date();
  const add = (days) => {
    const next = new Date(base);
    next.setDate(base.getDate() + days);
    return toYmd(next);
  };
  /* 토요일까지 며칠 남았나 — 오늘이 토요일이면 다음 주가 아니라 오늘이다 */
  const toSaturday = (6 - base.getDay() + 7) % 7;
  return [
    { label: "오늘", ymd: add(0) },
    { label: "내일", ymd: add(1) },
    { label: "이번 주말", ymd: add(toSaturday) },
  ];
}

/**
 * 단지 상세 머리말의 "임장 계획" 단추(📅).
 *
 * <p><b>관심·목표가·메모·임장과 같은 줄에 둔다</b> — 본문에 두면 평형 조각들과 한 덩어리로
 * 읽힌다(임장 기록에서 겪은 것과 같다). 아이콘만 두는 것도 같은 이유다: 글자를 붙이면
 * 머리말이 눌려 단지 이름이 여러 줄로 쪼개진다.
 *
 * <p>창은 <b>`document.body` 로 내보낸다</b> — 왼쪽 패널의 `transform` 이 그 안의
 * `position: fixed` 를 가두는 기준이 된다(비교 창·임장 창에서 겪은 함정).
 */
export function VisitPlanButton({
  // "tool" 이면 단지 상세 머리말의 이름 단 버튼 줄 모양(ToolButton.js)
  variant,
  propertyType = "apt",
  aptSeq,
  planReady,
  reloadKey,
  onChanged,
}) {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState(null);
  const loggedIn = isLoggedIn();

  useEffect(() => {
    if (!planReady || !loggedIn || !aptSeq) {
      setPlan(null);
      return undefined;
    }
    let alive = true;
    /*
      이 단지의 **앞으로 올 일정 한 건**만 본다. 목록 전체를 받아 걸러도 되지만,
      서버가 날짜로 걸러 주면 지난 계획이 수백 개여도 응답이 작다.
    */
    fetchPlans({ status: "PLANNED", from: todayYmd() })
      .then((data) => {
        if (!alive) return;
        const rows = (data && data.items) || [];
        setPlan(rows.find((row) => row.apt_seq === aptSeq) || null);
      })
      /* 이 단추가 없다고 상세가 멈추면 안 된다 — 조용히 비운다 */
      .catch(() => {
        if (alive) setPlan(null);
      });
    return () => {
      alive = false;
    };
  }, [planReady, loggedIn, aptSeq, reloadKey]);

  if (!planReady || !loggedIn) return null;

  const title = plan
    ? `${formatPlanDate(plan.plan_date)}${plan.plan_time ? ` ${plan.plan_time}` : ""} 방문 예정 — 고치기`
    : "임장 계획하기";

  return (
    <>
      {variant === "tool" ? (
        /* 계획이 있으면 이름 대신 그 날짜(예: 12.20)를 적는다 — 열어 보지 않아도 언제인지 보인다 */
        <ToolButton
          icon="📅"
          label={plan ? String(plan.plan_date || "").slice(5).replace("-", ".") || "임장 계획" : "임장 계획"}
          tone={plan ? "on" : "off"}
          style={{ order: 2 }}
          onClick={() => setOpen(true)}
          title={title}
        />
      ) : (
        <button type="button" style={buttonStyle} onClick={() => setOpen(true)} title={title}>
          <span style={iconStyle} aria-hidden="true">
            📅
          </span>
          {plan && <span style={dotStyle} aria-hidden="true" />}
        </button>
      )}

      {open &&
        createPortal(
          <div
            style={backStyle}
            role="dialog"
            aria-modal="true"
            aria-label="임장 계획하기"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <div style={sheetStyle}>
              <div style={sheetTopStyle}>
              <div style={sheetHeadStyle}>
                <span style={sheetIconStyle} aria-hidden="true">
                  📅
                </span>
                임장 계획하기
                <button
                  type="button"
                  style={sheetCloseStyle}
                  onClick={() => setOpen(false)}
                  aria-label="닫기"
                >
                  ✕
                </button>
              </div>
              <p style={sheetHintStyle}>
                정해 두면 내 임장 노트의 임장 계획에 모입니다. 다녀오면 다녀옴으로 바꿔 주세요.
              </p>
              </div>
              <PlanForm
                aptSeq={aptSeq}
                propertyType={propertyType}
                initial={plan}
                onSaved={(saved) => {
                  setPlan(saved && saved.plan_id ? saved : null);
                  if (onChanged) onChanged();
                }}
                onClose={() => setOpen(false)}
              />
              {plan && (
                <div style={sheetFootStyle}>
                  <button
                    type="button"
                    style={ghostButton}
                    onClick={() =>
                      deletePlan(plan.plan_id)
                        .then(() => {
                          setPlan(null);
                          setOpen(false);
                          if (onChanged) onChanged();
                        })
                        .catch(() => setOpen(false))
                    }
                  >
                    이 일정 지우기
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

const listStyle = { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.35rem" };

/* 같은 날 동선 줄(2026-12-16). 계획 줄과 구분되게 테두리 없이 옅은 바탕만 깐다 */
const routeBarStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  flexWrap: "wrap",
  marginTop: "0.2rem",
  padding: "0.3rem 0.35rem 0.3rem 0.6rem",
  borderRadius: "8px",
  background: colors.accentSoft,
};
const routeBarTextStyle = { fontSize: "0.78rem", color: colors.textSoft, minWidth: 0 };
const routeBarDateStyle = { color: colors.text, fontWeight: 700, marginRight: "0.35rem" };
const routeButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.25rem",
  height: "26px",
  boxSizing: "border-box",
  padding: "0 0.6rem",
  borderRadius: "999px",
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSolid,
  color: "#fff",
  fontSize: "0.74rem",
  fontWeight: 600,
  fontFamily: "inherit",
  whiteSpace: "nowrap",
  cursor: "pointer",
};

const rowStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "stretch",
  gap: "0.4rem",
  minWidth: 0,
  padding: "0.4rem 0.6rem",
  borderRadius: "8px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  lineHeight: 1.3,
};

const notifyOnStyle = {
  /*
    **늘어나지 않게 둔다**(2026-12-15 사용자 지적: "UI 가 다 깨져서 나와"). 종전에는
    `flex: 1 0 100%`(가로로 꽉 찬 띠)였는데, 줄을 위아래로 쌓도록 바꾸면서 그 값의 뜻이
    **세로로 늘어나라**로 뒤집혀 알림 줄이 부풀어 아래 줄을 덮었다.
  */
  flex: "0 0 auto",
  display: "inline-flex",
  alignItems: "center",
  height: "26px",
  boxSizing: "border-box",
  padding: "0 0.5rem",
  borderRadius: "999px",
  border: `1px solid ${colors.teal}`,
  background: colors.tealSoft,
  color: colors.teal,
  fontSize: "0.7rem",
  fontWeight: 700,
  fontFamily: "inherit",
  whiteSpace: "nowrap",
  cursor: "pointer",
};

const notifyOffStyle = {
  ...notifyOnStyle,
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textFaint,
};

/* 지난 일정은 **지우지 않고 가라앉힌다** — 언제 다녀왔는지가 기록이다 */
const rowDimStyle = { ...rowStyle, opacity: 0.6 };

const whenStyle = {
  flex: "0 0 auto",
  display: "inline-flex",
  alignItems: "baseline",
  gap: "0.25rem",
  minWidth: "3.4rem",
  fontSize: "0.78rem",
  fontWeight: 700,
  color: colors.warn,
};

const whenDimStyle = { ...whenStyle, color: colors.textFaint };

const timeStyle = { fontSize: "0.72rem", fontWeight: 600, color: colors.textSoft };

/* 이름 칸만 줄어든다 — 넘치면 말줄임해 줄이 두 줄로 늘어나지 않게 한다 */
const nameStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  textAlign: "left",
  border: "none",
  background: "none",
  padding: 0,
  font: "inherit",
  fontSize: "0.8rem",
  fontWeight: 600,
  color: colors.text,
  cursor: "pointer",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const umdStyle = { marginLeft: "0.35rem", fontSize: "0.72rem", fontWeight: 400, color: colors.textFaint };

/** 이름과 글을 끊는 가운뎃점 */
const memoDotStyle = { margin: "0 0.3rem", color: colors.textFaint };

/** 메모 앞에 붙는 이름 — 단추가 아니므로 테두리를 두르지 않는다 */
const memoTagStyle = {
  fontSize: "0.68rem",
  fontWeight: 700,
  color: colors.textFaint,
};

const memoStyle = {
  /* 제 줄을 쓰되 **왼쪽 끝에서 시작**한다 — 날짜 · 단지 이름과 같은 선이다 */
  display: "block",
  minWidth: 0,
  marginTop: "-0.1rem",
  fontSize: "0.73rem",
  color: colors.textSoft,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const doneTagStyle = {
  flex: "0 0 auto",
  fontSize: "0.68rem",
  fontWeight: 700,
  color: colors.teal,
};

const cancelTagStyle = { ...doneTagStyle, color: colors.textFaint };

/** 첫 줄 — 언제 · 어디. 좁아지면 접힌다. */
const headStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "0.5rem",
  minWidth: 0,
};

/** 둘째 줄 — 왼쪽은 하는 일, 오른쪽은 정리. 좁으면 아래로 접힌다. */
const actionsStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: "0.3rem",
};
const actionGroupStyle = { display: "inline-flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" };
const actionGroupEndStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.25rem",
  marginLeft: "auto",
  flex: "0 0 auto",
};

/*
  **줄의 버튼 높이를 하나로 맞춘다**(2026-12-16 사용자 지적). 임장 기록하기(26px)만 키가
  커서 한 줄에 높이가 두 가지로 보였다. 아이콘과 글자 사이는 좁게 둔다(0.18rem).
*/
const miniStyle = {
  ...ghostButton,
  gap: "0.18rem",
  height: "26px",
  boxSizing: "border-box",
  padding: "0 0.5rem",
  borderRadius: "999px",
  fontSize: "0.72rem",
  whiteSpace: "nowrap",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raised,
};

/* 버튼 안 아이콘 — 임장 기록하기의 📋 와 같은 크기 */
const miniIconStyle = { fontSize: "0.8rem", lineHeight: 1 };

/** 다녀옴 — 계획을 끝맺는 손잡이라 한 단 또렷하다 */
const doneButtonStyle = {
  ...miniStyle,
  border: `1px solid ${colors.accentBar}`,
  background: colors.accentSoft,
  color: colors.accent,
  fontWeight: 700,
};

/*
  정리 쪽 — **테두리는 두고 색만 죽인다**(2026-12-15 사용자 지정). 테두리가 없으면
  눌리는 자리인지 글자인지 구분되지 않는다. 하는 일 쪽보다 조용하면 된다.
*/
const quietStyle = {
  ...ghostButton,
  height: "26px",
  boxSizing: "border-box",
  padding: "0 0.5rem",
  borderRadius: "999px",
  fontSize: "0.7rem",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textFaint,
};
const deleteStyle = {
  ...quietStyle,
  border: `1px solid ${colors.dangerLine}`,
  color: colors.danger,
};

const pastHeadStyle = {
  margin: "0.8rem 0 0.35rem",
  fontSize: "0.74rem",
  fontWeight: 700,
  color: colors.textFaint,
};

const emptyStyle = { ...hint, margin: 0 };

const kakaoRowStyle = {
  display: "flex",
  gap: "0.45rem",
  alignItems: "flex-start",
  margin: 0,
  color: colors.text,
  fontSize: "0.78rem",
  lineHeight: 1.4,
};

const kakaoHintStyle = {
  display: "block",
  marginTop: "0.12rem",
  color: colors.textFaint,
  fontSize: "0.7rem",
};

const kakaoLinkStyle = {
  display: "block",
  width: "100%",
  padding: "0.4rem 0.5rem",
  borderRadius: "8px",
  border: `1px dashed ${colors.lineStrong}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.74rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
};

const errorStyle = {
  margin: "0 0 0.5rem",
  padding: "0.45rem 0.6rem",
  borderRadius: "8px",
  border: `1px solid ${colors.dangerLine}`,
  background: colors.dangerSoft,
  color: colors.danger,
  fontSize: "0.76rem",
};

/*
  창 안에서는 **테두리 없이** 둔다. 카드 안에 카드가 들어가면 선이 두 겹으로 겹쳐 보인다.
  단지 상세 본문에 바로 넣을 때를 대비해 바탕색은 그대로 둔다.
*/
// 창 안에서 머리 아래를 다 쓰는 세로 틀 — 몸통이 스크롤하고 버튼 줄은 아래에 붙는다
const formStyle = { display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0 };
const formBodyStyle = { ...sheetBody("1.2rem"), display: "grid", gap: "0.6rem", alignContent: "start" };
const formFootStyle = sheetFoot("1.2rem");

/* 고른 날을 글로 다시 보여 주는 줄 */
const pickedStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.45rem",
  flexWrap: "wrap",
};

const pickedDateStyle = { fontSize: "0.92rem", fontWeight: 700, color: colors.text };

const pickedWhenStyle = {
  padding: "0.1rem 0.42rem",
  borderRadius: "999px",
  background: colors.warnSoft,
  color: colors.warn,
  fontSize: "0.72rem",
  fontWeight: 700,
};

/* 시간 고르개 자리. 글자가 길지 않아 7rem 이면 "시간 미정" 도 줄바꿈 없이 들어간다 */
const timeWrapStyle = { marginLeft: "auto", width: "7rem", flex: "0 0 auto", display: "flex" };

const quickWrapStyle = { display: "flex", gap: "0.25rem" };

const quickStyle = {
  padding: "0.18rem 0.5rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const quickOnStyle = {
  ...quickStyle,
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSoft,
  color: colors.accent,
  fontWeight: 700,
};

const fieldStyle = { display: "grid", gap: "0.22rem", flex: "1 1 8rem", minWidth: 0 };

const fieldLabelStyle = { fontSize: "0.72rem", fontWeight: 600, color: colors.textSoft };

const inputStyle = { ...input, padding: "0.45rem 0.55rem", fontSize: "0.82rem" };

const formActionsStyle = { display: "flex", gap: "0.4rem", justifyContent: "flex-end" };

/* 머리말 단추 — 관심(★)·메모·임장(📋)과 같은 모양이라 한 묶음으로 읽힌다 */
const buttonStyle = {
  position: "relative",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  height: "26px",
  width: "28px",
  padding: 0,
  borderRadius: "999px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raised,
  color: colors.text,
  fontSize: "0.76rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const iconStyle = { fontSize: "0.86rem", lineHeight: 1 };

/** 정해 둔 일정이 있다는 점. 메모·임장 단추의 점과 같은 모양이다. */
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
  // 헤더(1000·1001)보다 위. 임장 창(1050)과 같은 층이다.
  zIndex: 1050,
  background: "rgba(4, 9, 20, 0.62)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};

const sheetStyle = sheetFrame({
  /*
    **창을 넉넉하게 연다**(2026-12-15 사용자 지적: "팝업의 height 가 너무 작다").
    종전에는 입력칸 두 줄뿐이라 납작했다. 달력이 들어오며 본문이 생겼고, 폰에서는
    세로가 모자랄 수 있어 `maxHeight` 안에서 스크롤한다.
  */
  width: "min(420px, 94vw)",
  maxHeight: "92vh",
  boxSizing: "border-box",
  borderRadius: "16px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
});

const sheetHeadStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.45rem",
  fontSize: "1rem",
  fontWeight: 700,
  color: colors.text,
  marginBottom: "0.3rem",
};

// 창 머리 — 제목과 안내 한 줄. 스크롤해도 위에 붙어 있다
const sheetTopStyle = sheetHead("1.2rem");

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

const sheetIconStyle = { fontSize: "1.05rem", lineHeight: 1 };

const sheetHintStyle = { ...hint, margin: 0 };

// 일정 지우기 줄 — 저장 줄 아래에 붙는다(스크롤하지 않는다)
const sheetFootStyle = { display: "flex", justifyContent: "flex-end", flexShrink: 0, padding: "0 1.2rem 0.8rem" };

export default VisitPlans;
