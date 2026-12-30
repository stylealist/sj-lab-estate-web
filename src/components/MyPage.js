import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearRecent,
  fetchFavorites,
  fetchNotes,
  fetchPlans,
  fetchReviews,
  fetchRecent,
  clearFavoriteTarget,
  formatCount,
  formatManwon,
  formatManwonShort,
  isLoggedIn,
  removeFavorite,
  saveFavoriteTarget,
  saveNote,
} from "../api";
import { card, checkbox, colors, ghostButton, hint, label as labelStyle, primaryButton } from "../theme";
import ComplexCompare from "./ComplexCompare";
import KakaoLink from "./KakaoLink";
import SharedReports from "./SharedReports";
import { useShareReady } from "../shareReady";
import LoadingBar from "./LoadingBar";
import TargetForm from "./TargetForm";
import VisitPlans, { todayYmd } from "./VisitPlans";
// 항목 목록과 별은 VisitReview 가 내보낸다 — 두 곳에 따로 적으면 항목이 엇갈린다
import VisitReview, { REVIEW_ITEMS, Stars } from "./VisitReview";
import { ASKING_TONE_COLOR, askingRef, listingPlace, listingsOf } from "../askingRef";

/*
  **비교는 2~4개**다(왼쪽 패널과 같은 값). 하나는 비교가 아니고, 다섯 개부터는 가로로 다
  들어오지 않는다 — 비교 창이 같은 규칙으로 그려진다.
*/
const COMPARE_MIN = 2;
const COMPARE_MAX = 4;

/*
  **마지막으로 받은 목록을 들고 있는다**(2026-12-17 사용자 지적: "정보들이 없다가 나타나 UI 변동성이
  있어 보이고 로딩도 너무 느려"). 이 화면은 지도와 오갈 때마다 새로 그려져(라우터가 없다) 들어올
  때마다 빈 화면 → 목록 순으로 바뀌었다. 같은 계정이면 받아 둔 것을 바로 그리고 뒤에서 새로 받는다.
*/
let snapshot = null;
// 카카오 칸을 한 번이라도 받았는지 — 목록보다 먼저 끝날 수 있어 snapshot 과 따로 둔다
let kakaoSettledOnce = false;

function currentUsername() {
  try {
    return (window.SjLabAuth && window.SjLabAuth.getUsername && window.SjLabAuth.getUsername()) || "";
  } catch (e) {
    return "";
  }
}

/**
 * <b>내 단지</b> — 관심 단지와 메모를 한 화면에 펼쳐 보는 곳(2026-11-25 사용자 요청).
 *
 * <p><b>왼쪽 패널의 "내 단지" 탭과 무엇이 다른가.</b> 패널은 폭이 380~420px 이고 관심 · 최근 ·
 * 메모 · 내 정보가 <b>작은 탭으로 나뉘어</b> 있어, 관심 단지와 메모를 <b>동시에</b> 볼 수 없었다
 * (사용자 지적: "한눈에 볼 수 있으면 좋겠다"). 이 화면은 지도를 내려놓고 **가로를 전부 써서**
 * 관심 단지를 카드로 펼치고 메모를 그 안에 그대로 보여 준다.
 *
 * <p><b>둘 다 남긴다.</b> 패널 탭은 지도를 보면서 꺼내 쓰는 쪽이고(고르면 그 자리에서 지도가
 * 움직인다), 이 화면은 "내가 모아 둔 것 전체"를 훑는 쪽이다. 서로 대신하지 못한다.
 *
 * <p><b>메모를 여기서 바로 고친다.</b> 모아 놓고 보는 화면에서 고치러 다시 지도로 들어가야
 * 한다면 모아 둔 보람이 없다. 저장은 칸을 벗어날 때만 보낸다(글자마다 보내지 않는다).
 *
 * <p><b>카드를 누르면 지도로 돌아가 그 단지를 연다</b> — 서버가 목록에 좌표를 함께 실어 보내
 * 지도가 그 자리로 간다(좌표를 아직 못 받은 단지는 패널만 열린다).
 */
/** 20261120 → "11.20". 카드 안의 좁은 줄이라 연도는 떼고 적는다. */
function formatYmdDot(ymd) {
  const text = String(ymd || "");
  if (text.length !== 8) return "";
  return `${text.slice(4, 6)}.${text.slice(6, 8)}`;
}

function MyPage({
  propertyType,
  memberReady,
  // 회원 상태를 받았는지 — 받기 전에는 "쓸 수 없습니다" 가 아니라 뼈대를 그린다(2026-12-17)
  statusKnown = true,
  targetReady,
  reviewReady,
  reviewFileReady,
  reviewExtraReady,
  reviewAskingReady,
  planReady,
  kakaoNotice,
  reloadKey,
  onChanged,
  onSelectComplex,
  // 같은 날 동선 보기(2026-12-16). 누르면 지도로 넘어가 그날 동선을 그린다
  onShowRoute,
}) {
  /*
    이름은 출입증에 이미 있다 — 종전에는 이름 하나를 얻으려고 `/member/me` 를 불렀는데, 그 API 가
    안에서 관심 단지 목록을 한 번 더 계산해 **같은 무거운 질의가 동시에 두 번** 돌았다.
  */
  const username = currentUsername();
  const cached = snapshot && snapshot.username === username ? snapshot : null;
  const [favorites, setFavorites] = useState(cached ? cached.favorites : []);
  const [notes, setNotes] = useState(cached ? cached.notes : []);
  const [recent, setRecent] = useState(cached ? cached.recent : []);
  const [loading, setLoading] = useState(false);
  /*
    **목록과 카카오 칸을 모두 받은 뒤에 한꺼번에 그린다**(2026-12-17). 종전에는 빈 목록으로 먼저
    그려 "담아 둔 단지가 없습니다" · 숫자 0 이 보였다가 바뀌었고, 카카오 칸이 뒤늦게 끼어들어
    탭과 목록이 아래로 밀렸다. 그 사이에는 같은 자리에 뼈대(회색 상자)를 둔다.
  */
  const [loaded, setLoaded] = useState(Boolean(cached));
  const [kakaoSettled, setKakaoSettled] = useState(kakaoSettledOnce);
  const [error, setError] = useState("");
  const [sort, setSort] = useState("recent");
  const [onlyNew, setOnlyNew] = useState(false);
  // 임장 기록(2026-12-01 사용자 요청: "마이페이지에도 임장 탭이 있어서 나눠서 볼 수 있으면")
  const [reviews, setReviews] = useState(cached ? cached.reviews : []);
  /*
    갈 예정인 계획 **개수만** 들고 있다(2026-12-15). 목록은 `VisitPlans` 가 스스로 받으므로
    여기서는 요약 숫자와 탭 배지에 쓸 값만 필요하다. 지난 계획은 세지 않는다 — 이 숫자가
    말하려는 것은 "앞으로 갈 곳" 이다.
  */
  const [planCount, setPlanCount] = useState(cached ? cached.planCount : 0);
  /*
    **기본 탭은 임장 기록이다**(2026-12-15 사용자 요청). 이 사이트가 하는 일이 가 본 집을
    남기는 것인데, 기본이 관심 단지면 들어온 사람이 그 기능을 못 보고 지나간다.

    **첫 값을 "review" 로 두지 않는다.** 기록 표가 없는 DB 가 정상적인 상태인데
    (`reviewReady === false`), 그때는 임장 탭 단추도 본문도 그려지지 않아 **빈 화면**이 된다.
    그래서 관심 단지로 시작해 두고, 쓸 수 있다는 것이 확인되면 **사용자가 아직 탭을 고르기
    전일 때만** 한 번 옮긴다.
  */
  // 상태를 이미 받았으면 처음부터 임장 기록으로 연다 — 관심 단지가 잠깐 보였다가 바뀌지 않게
  const [tab, setTab] = useState(reviewReady ? "review" : "favorite");
  const tabTouchedRef = useRef(false);
  useEffect(() => {
    if (reviewReady && !tabTouchedRef.current) setTab("review");
  }, [reviewReady]);
  const selectTab = (key) => {
    tabTouchedRef.current = true;
    setTab(key);
  };
  // 보고서 공유(2026-12-30). 공유 표가 없으면 탭을 그리지 않는다
  const shareReady = useShareReady();
  // 나란히 비교할 단지(관심 단지 카드에서 고른다) — 2~4개
  const [picked, setPicked] = useState([]);
  const [comparing, setComparing] = useState(false);

  const loggedIn = isLoggedIn();

  const load = useCallback(() => {
    if (!memberReady || !loggedIn) return;
    setLoading(true);
    setError("");
    Promise.all([
      fetchFavorites(),
      fetchNotes(),
      fetchRecent(),
      // 표가 없으면 이 기능만 비운다 — 나머지 목록까지 멈추면 안 된다
      reviewReady ? fetchReviews().catch(() => null) : null,
      planReady
        ? fetchPlans({ status: "PLANNED", from: todayYmd() }).catch(() => null)
        : null,
    ])
      .then(([fav, note, rec, review, plan]) => {
        const next = {
          username: currentUsername(),
          favorites: (fav && fav.items) || [],
          notes: (note && note.items) || [],
          recent: (rec && rec.items) || [],
          reviews: (review && review.items) || [],
          planCount: ((plan && plan.items) || []).length,
        };
        snapshot = next;
        setFavorites(next.favorites);
        setNotes(next.notes);
        setRecent(next.recent);
        setReviews(next.reviews);
        setPlanCount(next.planCount);
      })
      .catch((e) => setError(e.message || "내 단지를 불러오지 못했습니다."))
      .finally(() => {
        setLoading(false);
        // 실패해도 연다 — 그래야 오류 문구가 보인다
        setLoaded(true);
      });
  }, [memberReady, reviewReady, planReady, loggedIn]);

  const handleKakaoSettled = useCallback(() => {
    kakaoSettledOnce = true;
    setKakaoSettled(true);
  }, []);

  useEffect(load, [load, reloadKey]);

  /*
    계획을 바꾸면 갈 예정 개수만 맞춘다. 화면 전체를 다시 받으면 "불러오는 중" 이
    탭 위에 생겼다가 사라져 일정이 위아래로 움직인다. 숫자는 목록이 넘겨 준다.
  */
  const handlePlanChanged = useCallback((count) => {
    if (typeof count === "number") setPlanCount(count);
  }, []);

  const newCountOf = (row) =>
    (Number(row.trade_new_count) || 0) + (Number(row.rent_new_count) || 0);

  /** 목표가에 닿았는지 — 서버가 "정한 뒤에 올라온 거래" 만 세어 준다. */
  const targetHitOf = (row) => Number(row.target_hit_count) || 0;

  /**
   * 목표가를 이 화면에서 바로 정하거나 고친다(2026-11-26 사용자 요청).
   *
   * <p>입력칸은 단지 상세와 **같은 것**을 쓴다(`TargetForm`). 다만 이 화면은 그 단지에 어떤
   * 평형이 있는지 모르므로 평형을 숫자로 받는다(비우면 모든 평형).
   */
  const saveTarget = (aptSeq, payload) =>
    saveFavoriteTarget(aptSeq, payload)
      .then(() => {
        load();
        if (onChanged) onChanged();
      })
      .catch((e) => {
        setError(e.message || "목표가를 저장하지 못했습니다.");
        throw e;
      });

  /** 메모만 남긴 단지를 **관심으로 올린다** — 그래야 목표가도 붙일 수 있다. */
  const keep = (row) => {
    addFavorite(row.apt_seq, {
      property_type: row.property_type || propertyType,
      umd_nm: row.umd_nm,
      apt_nm: row.apt_nm,
    })
      .then(() => {
        load();
        if (onChanged) onChanged();
      })
      .catch((e) => setError(e.message || "관심 단지로 담지 못했습니다."));
  };

  /** 목표가를 지운다. 관심 단지는 그대로 두고 알림만 끈다. */
  const dropTarget = (aptSeq) => {
    clearFavoriteTarget(aptSeq)
      .then(() => {
        load();
        if (onChanged) onChanged();
      })
      .catch((e) => setError(e.message || "목표가를 지우지 못했습니다."));
  };

  /*
    **정렬과 거르개는 화면에서만 한다** — 많아야 수십 건이라 서버에 다시 묻는 것이 더 느리고,
    고를 때마다 깜빡이지도 않는다.
  */
  const shownFavorites = useMemo(() => {
    let rows = favorites.slice();
    if (onlyNew) rows = rows.filter((row) => newCountOf(row) > 0);
    if (sort === "new") rows.sort((a, b) => newCountOf(b) - newCountOf(a));
    // 닿은 단지가 먼저, 그다음 목표가를 정해 둔 단지 — 정하지 않은 단지는 뒤로
    else if (sort === "target")
      rows.sort(
        (a, b) =>
          targetHitOf(b) - targetHitOf(a) ||
          (b.target_amount ? 1 : 0) - (a.target_amount ? 1 : 0)
      );
    else if (sort === "name")
      rows.sort((a, b) => String(a.apt_nm || "").localeCompare(String(b.apt_nm || ""), "ko"));
    return rows;
  }, [favorites, sort, onlyNew]);

  /** 점수 높은 순 — 안 매긴 기록(사진만 올린 것)은 뒤로 보낸다. */
  const sortedReviews = useMemo(
    () =>
      reviews.slice().sort((a, b) => {
        const av = a.score_avg == null ? -1 : Number(a.score_avg);
        const bv = b.score_avg == null ? -1 : Number(b.score_avg);
        if (av !== bv) return bv - av;
        return String(b.update_at || "").localeCompare(String(a.update_at || ""));
      }),
    [reviews]
  );

  /** 단지 키로 관심 단지 줄을 바로 찾는다 — 비교 창에 넘길 단지를 고른 순서대로 꺼낸다. */
  const favMap = useMemo(() => {
    const map = {};
    favorites.forEach((row) => {
      map[row.apt_seq] = row;
    });
    return map;
  }, [favorites]);

  /** 단지 키로 메모를 바로 찾는다 — 비교 창이 "내 메모" 줄에 적는다. */
  const noteMap = useMemo(() => {
    const map = {};
    notes.forEach((row) => {
      if (row.note) map[row.apt_seq] = row.note;
    });
    return map;
  }, [notes]);

  /** 단지 키로 임장 기록을 바로 찾는다 — 비교 창이 가격 옆에 내 점수를 세운다. */
  const reviewMap = useMemo(() => {
    const map = {};
    reviews.forEach((row) => {
      if (row && row.apt_seq) map[row.apt_seq] = row;
    });
    return map;
  }, [reviews]);

  /*
    **비교할 단지 고르기**(2026-12-08 사용자 요청: "마이페이지에서도 비교 버튼"). 종전에는
    지도 왼쪽 패널에서만 고를 수 있었다.

    **여기서는 고르는 단계를 둔다** — 보고서와 달리 비교는 "전부" 를 담을 수 없다(넷까지다).
    대신 고른 개수와 단추를 **화면 아래에 띄워** 어디까지 내려가도 보이게 한다.
  */
  const togglePick = (aptSeq) => {
    setPicked((prev) => {
      if (prev.indexOf(aptSeq) !== -1) return prev.filter((key) => key !== aptSeq);
      if (prev.length >= COMPARE_MAX) return prev;
      return prev.concat(aptSeq);
    });
  };

  /** 고른 순서대로 — 비교 창의 칸 순서가 고른 순서와 같아야 헷갈리지 않는다. */
  const comparePicked = useMemo(
    () => picked.map((key) => favMap[key]).filter(Boolean),
    [picked, favMap]
  );

  const drop = (aptSeq) => {
    removeFavorite(aptSeq)
      .then(() => {
        setFavorites((prev) => prev.filter((row) => row.apt_seq !== aptSeq));
        setPicked((prev) => prev.filter((key) => key !== aptSeq));
        if (onChanged) onChanged();
      })
      .catch((e) => setError(e.message || "빼지 못했습니다."));
  };

  const persistNote = (aptSeq, text) => {
    saveNote(aptSeq, text, propertyType)
      .then(() => {
        if (onChanged) onChanged();
      })
      .catch((e) => setError(e.message || "메모를 저장하지 못했습니다."));
  };

  if (!statusKnown) {
    return (
      <Shell>
        <LoadingBar active />
        <PageSkeleton username={username} />
      </Shell>
    );
  }

  if (!memberReady) {
    return (
      <Shell>
        <div style={emptyStyle}>
          <b style={emptyTitleStyle}>아직 쓸 수 없습니다</b>
          관심 단지·메모를 담아 두는 저장소가 준비되지 않았습니다. 관리자가 준비하면 바로 켜집니다.
        </div>
      </Shell>
    );
  }

  if (!loggedIn) {
    return (
      <Shell>
        <div style={emptyStyle}>
          <b style={emptyTitleStyle}>로그인하면 쓸 수 있습니다</b>
          관심 단지와 메모는 계정에 저장되므로 다른 기기에서도 그대로 보입니다. 지도에서 단지를
          열고 <b>☆</b> 를 누르면 여기에 모입니다.
        </div>
      </Shell>
    );
  }

  const newTotal = favorites.reduce((sum, row) => sum + newCountOf(row), 0);
  const targetTotal = favorites.filter((row) => row.target_amount).length;
  const targetHitTotal = favorites.filter((row) => targetHitOf(row) > 0).length;
  const ready = loaded && kakaoSettled;

  return (
    <Shell>
      <LoadingBar active={loading || !ready} />
      <section style={topStyle}>
        <div style={profileStyle}>
          <span style={avatarStyle} aria-hidden="true">
            {(username || "?").slice(0, 1).toUpperCase()}
          </span>
          <div style={{ minWidth: 0 }}>
            {/*
              머리말은 **"마이페이지"**, 계정 이름은 그 아래다(2026-11-25 사용자 요청).
              종전에는 계정 이름이 머리말이라 "여기가 어디인지" 보다 "내가 누구인지" 가 먼저
              보였다 — 화면 이름이 먼저 와야 헤더의 단추와 이어 읽힌다.
            */}
            <h1 style={titleStyle}>내 임장 노트</h1>
            <p style={subTitleStyle}>
              <b style={meNameStyle}>{username || "로그인 계정"}</b> 님이 가 본 단지와
              담아 둔 단지 · sj-lab 계정
            </p>
          </div>
        </div>

        {!ready ? (
          <StatSkeleton count={reviewReady ? 5 : 4} />
        ) : (
        <div style={statRowStyle}>
          {reviewReady && <Stat label="가 본 단지" value={reviews.length} />}
          {/* 갈 곳이 없으면 칸을 만들지 않는다 — 늘 0 인 숫자는 자리만 먹는다 */}
          {planReady && planCount > 0 && (
            <Stat label="갈 예정" value={planCount} tone="warn" />
          )}
          <Stat label="관심 단지" value={favorites.length} />
          <Stat label="메모" value={notes.length} />
          <Stat label="최근 본 단지" value={recent.length} />
          <Stat label="새 거래" value={newTotal} tone={newTotal > 0 ? "warn" : undefined} />
          {/* 목표가를 하나도 안 정했으면 칸을 만들지 않는다 — 늘 0 인 숫자는 자리만 먹는다 */}
          {targetReady && targetTotal > 0 && (
            <Stat
              label="목표가 도달"
              value={`${targetHitTotal} / ${targetTotal}`}
              tone={targetHitTotal > 0 ? "warn" : undefined}
            />
          )}
        </div>
        )}
      </section>

      {!ready && <BodySkeleton />}
      {/* 받는 동안에도 붙여 둔다 — 카카오 칸이 제 상태를 받아야 끝을 알 수 있다 */}
      <div style={ready ? undefined : hiddenStyle}>
      {error && <div style={errorStyle}>{error}</div>}

      {/*
        카카오톡 알림은 **관심 단지 목록 위**에 둔다. 목록 아래에 두면 단지를 많이 담은 뒤에는
        스크롤을 한참 내려야 보이고, 설정은 목록보다 앞에 오는 것이 자연스럽다.
        쓸 수 없는 상태(키 없음·표 없음)면 KakaoLink 가 스스로 아무것도 그리지 않는다.
      */}
      <KakaoLink
        reloadKey={reloadKey}
        notice={kakaoNotice}
        onChanged={onChanged}
        onSettled={handleKakaoSettled}
      />

      {/*
        **탭으로 나눠 본다**(2026-12-01 사용자 요청). 종전에는 관심 · 메모만 · 최근 본 단지가
        한 장에 세로로 이어져, 임장 기록까지 더하면 아래로 한참 내려가야 했다. **기본은
        임장 기록이다**(2026-12-15 사용자 요청) — 이 사이트가 하는 일이고, 관심 단지는
        거기에 담기까지의 과정이다.
      */}
      <div style={tabRowStyle} role="tablist" aria-label="내 단지 보기">
        {[
          ...(planReady ? [["plan", "임장 계획", planCount]] : []),
          ...(reviewReady ? [["review", "임장 기록", reviews.length]] : []),
          ["favorite", "관심 단지", favorites.length],
          ["recent", "최근 본", recent.length],
          ...(shareReady ? [["share", "공유", 0]] : []),
        ].map(([key, text, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            style={tab === key ? tabOnStyle : tabStyle}
            onClick={() => selectTab(key)}
          >
            {text}
            {count > 0 && <span style={tabCountStyle}>{count}</span>}
          </button>
        ))}
      </div>

      <section style={tab === "favorite" ? sectionStyle : hiddenStyle}>
        <div style={sectionHeadStyle}>
          <h2 style={sectionTitleStyle}>
            관심 단지 <span style={countStyle}>{favorites.length}</span>
          </h2>
          {/* 고르는 칸이 카드에 있다는 것을 한 줄로 알린다 — 고르기 시작하면 치운다 */}
          {favorites.length >= COMPARE_MIN && picked.length === 0 && (
            <span style={hintStyle}>카드 왼쪽 네모로 2~4곳을 고르면 나란히 비교합니다</span>
          )}
          {favorites.length > 0 && (
            <div style={controlRowStyle}>
              <button
                type="button"
                style={onlyNew ? toggleOnStyle : toggleStyle}
                onClick={() => setOnlyNew((prev) => !prev)}
                aria-pressed={onlyNew}
              >
                새 거래만
              </button>
              {[
                ["recent", "담은 순"],
                ["new", "새 거래 순"],
                ...(targetReady && targetTotal > 0 ? [["target", "목표 도달 순"]] : []),
                ["name", "이름 순"],
              ].map(([key, text]) => (
                <button
                  key={key}
                  type="button"
                  style={sort === key ? toggleOnStyle : toggleStyle}
                  onClick={() => setSort(key)}
                  aria-pressed={sort === key}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
        </div>

        {favorites.length === 0 ? (
          <div style={emptyStyle}>
            <b style={emptyTitleStyle}>담아 둔 단지가 없습니다</b>
            지도 화면에서 단지를 열고 <b>☆</b> 를 누르면 여기에 모이고, 지도 말풍선에도 별이
            붙습니다.
          </div>
        ) : shownFavorites.length === 0 ? (
          <div style={emptyStyle}>
            <b style={emptyTitleStyle}>새 거래가 올라온 단지가 없습니다</b>
            담아 둔 뒤로 아직 새 계약이 없습니다. "새 거래만" 을 꺼면 전부 보입니다.
          </div>
        ) : (
          <div style={gridStyle}>
            {shownFavorites.map((row) => (
              <FavoriteCard
                key={row.apt_seq}
                row={row}
                picked={picked.indexOf(row.apt_seq) !== -1}
                pickFull={picked.length >= COMPARE_MAX}
                onTogglePick={() => togglePick(row.apt_seq)}
                onOpen={() => onSelectComplex(row)}
                onDrop={() => drop(row.apt_seq)}
                onDropTarget={row.target_amount ? () => dropTarget(row.apt_seq) : null}
                onSaveTarget={(payload) => saveTarget(row.apt_seq, payload)}
                onSaveNote={(text) => persistNote(row.apt_seq, text)}
              />
            ))}
          </div>
        )}
      </section>

      {/*
        임장 기록(2026-12-01). **점수가 높은 순**이 기본이다 — "내가 가 본 곳 중 어디가
        제일 나았나" 가 이 목록을 보는 이유다. 카드를 누르면 지도로 돌아가 그 단지를 연다.
      */}
      {tab === "review" && (
        <section style={sectionStyle}>
          <div style={sectionHeadStyle}>
            <h2 style={sectionTitleStyle}>
              임장 기록 <span style={countStyle}>{reviews.length}</span>
            </h2>
            <span style={hintStyle}>
            카드의 수정으로 이 자리에서 고칩니다. 새 기록은 단지 상세의 📋 에서 남깁니다.
          </span>
          </div>
          {reviews.length === 0 ? (
            <div style={emptyStyle}>
              <b style={emptyTitleStyle}>남긴 임장 기록이 없습니다</b>
              단지를 열고 제목 줄의 <b>📋</b> 를 누르면 교통·학군·소음·관리를 별로 매기고
              사진·동영상을 붙일 수 있습니다.
            </div>
          ) : (
            <div style={gridStyle}>
              {sortedReviews.map((row) => (
                <ReviewCard
                  key={row.apt_seq}
                  row={row}
                  onOpen={() => onSelectComplex(row)}
                  /*
                    **이 자리에서 고친다**(2026-12-16 사용자 요청: "임장기록을 수정하는
                    기능이 없어"). 종전에는 카드를 누르면 지도로 넘어가 거기서 다시 📋 를
                    눌러야 했다 — 모아 놓고 보는 화면에서 고치려면 화면을 떠나야 했다.
                    창은 임장 계획 줄과 **같은 조각**을 쓴다(`VisitReview`).
                  */
                  edit={
                    <VisitReview
                      propertyType={row.property_type || "apt"}
                      aptSeq={row.apt_seq}
                      reviewReady={reviewReady}
                      fileReady={reviewFileReady}
                      extraReady={reviewExtraReady}
                      askingReady={reviewAskingReady}
                      complex={{ aptNm: row.apt_nm, umdNm: row.umd_nm }}
                      onChanged={load}
                      label="수정"
                    />
                  }
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/*
        임장 계획(2026-12-15). **기록 앞에 둔다** — 가 볼 곳을 정하는 일이 다녀와서 적는
        일보다 먼저다. 목록은 `VisitPlans` 가 스스로 받아 온다(이 화면의 다른 목록처럼
        한 번에 받으면, 표가 없는 DB 에서 그 호출만 빼는 분기가 또 하나 는다).
      */}
      {tab === "plan" && (
        <section style={sectionStyle}>
          <div style={sectionHeadStyle}>
            <h2 style={sectionTitleStyle}>임장 계획</h2>
            <span style={hintStyle}>
              단지를 열고 임장 계획을 세우면 여기에 모입니다. 다녀오면 다녀옴으로 바꿔 주세요.
            </span>
          </div>
          <VisitPlans
            reviewReady={reviewReady}
            fileReady={reviewFileReady}
            extraReady={reviewExtraReady}
            askingReady={reviewAskingReady}
            planReady={planReady}
            reloadKey={reloadKey}
            onSelectComplex={onSelectComplex}
            onShowRoute={onShowRoute}
            onChanged={handlePlanChanged}
          />
        </section>
      )}

      {tab === "recent" && (
        <section style={sectionStyle}>
          <div style={sectionHeadStyle}>
            <h2 style={sectionTitleStyle}>
              최근 본 단지 <span style={countStyle}>{recent.length}</span>
            </h2>
            <button
              type="button"
              style={toggleStyle}
              onClick={() =>
                clearRecent()
                  .then(() => setRecent([]))
                  .catch((e) => setError(e.message || "지우지 못했습니다."))
              }
            >
              기록 지우기
            </button>
          </div>
          <div style={chipWrapStyle}>
            {recent.map((row) => (
              <button
                key={row.apt_seq}
                type="button"
                style={recentChipStyle}
                onClick={() => onSelectComplex(row)}
                title={`${row.umd_nm || ""} · ${(row.viewed_at || "").slice(0, 16)}`}
              >
                {row.apt_nm || row.apt_seq}
              </button>
            ))}
          </div>
        </section>
      )}

      {/*
        공유한 보고서(2026-12-30). 링크는 끌 때까지 열려 있어 **무엇을 열어 두었는지 보고 끌 자리**가
        필요하다. 목록은 `SharedReports` 가 스스로 받아 온다(공유 표가 없는 DB 에서 그 호출만 빼려고).
      */}
      {tab === "share" && shareReady && (
        <section style={sectionStyle}>
          <div style={sectionHeadStyle}>
            <h2 style={sectionTitleStyle}>공유한 보고서</h2>
            <span style={hintStyle}>링크를 받은 사람은 로그인 없이 봅니다. 끄면 다시 켤 수 없습니다.</span>
          </div>
          <SharedReports reloadKey={reloadKey} />
        </section>
      )}

      {/*
        **고른 단지와 비교 단추는 화면 아래에 띄운다**(2026-12-08). 이 화면은 카드가 수십 개라
        위쪽 머리말에 두면 **아래로 내려가며 고르는 동안 사라진다** — 왼쪽 패널에서 같은 이유로
        아래로 옮겼다. 하나라도 고르면 나타나고, 지우면 사라진다.
      */}
      {tab === "favorite" && picked.length > 0 && (
        <div style={pickBarStyle}>
          <span style={pickCountStyle}>{picked.length}개 선택</span>
          <button type="button" style={pickClearStyle} onClick={() => setPicked([])}>
            지우기
          </button>
          <button
            type="button"
            style={picked.length >= COMPARE_MIN ? compareOnStyle : compareOffStyle}
            disabled={picked.length < COMPARE_MIN}
            onClick={() => setComparing(true)}
            title={
              picked.length >= COMPARE_MIN
                ? `${picked.length}개를 나란히 놓고 봅니다`
                : "2개 이상 고르면 눌립니다"
            }
          >
            비교
          </button>
        </div>
      )}

      {comparing && comparePicked.length >= COMPARE_MIN && (
        <ComplexCompare
          propertyType={propertyType}
          items={comparePicked}
          notes={noteMap}
          reviews={reviewMap}
          onClose={() => setComparing(false)}
        />
      )}
      </div>
    </Shell>
  );
}

export default MyPage;

/*
  받는 동안 그리는 뼈대(2026-12-17). **다 받은 뒤의 화면과 같은 자리 · 같은 크기**로 둔다 —
  머리 카드 · 탭 줄 · 카드 격자. 크기가 다르면 뼈대가 사라질 때 또 한 번 흔들린다.
*/
function PageSkeleton({ username }) {
  return (
    <>
      <section style={topStyle}>
        <div style={profileStyle}>
          <span style={avatarStyle} aria-hidden="true">
            {(username || "?").slice(0, 1).toUpperCase()}
          </span>
          <div style={{ minWidth: 0 }}>
            <h1 style={titleStyle}>내 임장 노트</h1>
            <p style={subTitleStyle}>
              <b style={meNameStyle}>{username || "로그인 계정"}</b> 님이 가 본 단지와 담아 둔 단지 · sj-lab 계정
            </p>
          </div>
        </div>
        <StatSkeleton count={5} />
      </section>
      <BodySkeleton />
    </>
  );
}

function StatSkeleton({ count }) {
  return (
    <div style={statRowStyle} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} style={statStyle}>
          <span style={{ ...skeletonBarStyle, width: "2.2rem", height: "1.15rem" }} />
          <span style={{ ...skeletonBarStyle, width: "3.6rem", height: "0.7rem" }} />
        </div>
      ))}
    </div>
  );
}

function BodySkeleton() {
  return (
    <div aria-busy="true" aria-label="내 임장 노트를 불러오는 중">
      <div style={tabRowStyle} aria-hidden="true">
        {["5.2rem", "5.2rem", "5.2rem", "4.2rem"].map((w, i) => (
          <span key={i} style={{ ...tabStyle, width: w, height: "2rem", boxSizing: "border-box" }} />
        ))}
      </div>
      <section style={sectionStyle} aria-hidden="true">
        <div style={sectionHeadStyle}>
          <span style={{ ...skeletonBarStyle, width: "7rem", height: "1.1rem" }} />
        </div>
        <div style={gridStyle}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={skeletonCardStyle}>
              <span style={{ ...skeletonBarStyle, width: "55%", height: "1rem" }} />
              <span style={{ ...skeletonBarStyle, width: "35%", height: "0.75rem" }} />
              <span style={{ ...skeletonBarStyle, width: "80%", height: "0.75rem", marginTop: "0.6rem" }} />
              <span style={{ ...skeletonBarStyle, width: "70%", height: "0.75rem" }} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * 임장 기록 카드. <b>평균 → 항목별 별 → 다녀온 날 → 한 줄평 → 첨부 개수</b> 순으로 적는다.
 * 사진은 여기서 받아 오지 않는다 — 카드가 수십 개일 수 있어 한 번에 다 받으면 화면이 멎는다.
 * 자세히 보려면 카드를 눌러 단지로 들어간다.
 */
function ReviewCard({ row, onOpen, edit }) {
  const avg = row.score_avg == null ? null : Number(row.score_avg);
  const photos = Number(row.photo_count) || 0;
  const videos = Number(row.video_count) || 0;
  /*
    **카드 전체를 단추로 두지 않는다**(2026-12-16). 고치기 단추가 안에 들어오는데
    단추 안의 단추는 브라우저가 받아 주지 않는다. 본문만 누르는 자리로 두고 단추는
    아래 줄에 세운다.
  */
  return (
    <div style={reviewCardStyle}>
      <button
        type="button"
        style={reviewBodyStyle}
        onClick={onOpen}
        title="지도에서 이 단지 열기"
      >
      <div style={reviewHeadStyle}>
        <span style={reviewNameStyle}>{row.apt_nm || row.apt_seq}</span>
        {avg != null && (
          <span style={reviewAvgStyle}>
            <Stars value={Math.round(avg)} /> {avg.toFixed(1)}
          </span>
        )}
      </div>
      <div style={reviewSubStyle}>
        {row.umd_nm || ""}
        {row.visit_date ? ` · ${row.visit_date} 방문` : ""}
      </div>
      <dl style={reviewListStyle}>
        {/* 그 기록에 없는 항목(예: 컬럼을 더하기 전의 주차)은 줄을 그리지 않는다 */}
        {REVIEW_ITEMS.filter((item) => row[item.key] !== undefined).map((item) => (
          <div key={item.key} style={reviewRowStyle}>
            <dt style={reviewKeyStyle}>{item.label}</dt>
            <dd style={reviewValStyle}>
              {row[item.key] ? <Stars value={Number(row[item.key])} /> : <span style={dashStyle}>-</span>}
            </dd>
          </div>
        ))}
      </dl>
      {/*
        호가(2026-12-16). **점수 줄 아래, 한 줄평 위**에 둔다 — 임장에서 들은 값이라
        내가 적은 글과 한 묶음이다. 안 적었으면 줄을 그리지 않는다.
      */}
      {/*
        매물이 여러 개일 수 있다(2026-12-17). 카드가 길어지지 않게 **세 개까지** 줄로 적고
        나머지는 "외 N개" 로 센다 — 전부 보려면 기록 창을 연다.
        **호가를 최근 실거래와 견준 한 줄**(2026-12-16)은 매물마다 붙는다. 계산은 서버가 하고
        여기서는 글로만 바꾼다(`askingRef`).
      */}
      {(() => {
        const listings = listingsOf(row).filter((l) => Number(l.asking_price) > 0 || l.agent_nm);
        if (!listings.length) return null;
        const shown = listings.slice(0, 3);
        return (
          <>
            {shown.map((one, index) => {
              const ref = askingRef(one);
              const place = listingPlace(one);
              return (
                <div key={one.listing_id || index}>
                  <p style={reviewAskingStyle}>
                    {one.asking_price ? `호가 ${formatManwon(Number(one.asking_price))}` : "호가 미기입"}
                    {one.asking_pyeong ? ` · ${one.asking_pyeong}평` : ""}
                    {place ? ` · ${place}` : ""}
                    {one.agent_nm ? <span style={reviewAgentStyle}>{` · ${one.agent_nm}`}</span> : null}
                  </p>
                  {ref ? (
                    <p style={{ ...reviewRefStyle, color: ASKING_TONE_COLOR[ref.tone] }} title={ref.detail}>
                      {ref.text}
                      {ref.detail ? <span style={reviewRefDetailStyle}>{ref.detail}</span> : null}
                    </p>
                  ) : null}
                </div>
              );
            })}
            {listings.length > shown.length ? (
              <p style={reviewRefDetailStyle}>{`매물 ${listings.length - shown.length}개 더`}</p>
            ) : null}
          </>
        );
      })()}
      {row.remark && <p style={reviewRemarkStyle}>{row.remark}</p>}
      {(photos > 0 || videos > 0) && (
        <p style={reviewFileStyle}>
          {photos > 0 && `사진 ${photos}장`}
          {photos > 0 && videos > 0 && " · "}
          {videos > 0 && `동영상 ${videos}개`}
        </p>
      )}
      </button>
      {edit && <div style={reviewActionsStyle}>{edit}</div>}
    </div>
  );
}

/** 화면 가운데에 폭을 제한해 둔 틀 — 소개·문의 화면과 같은 폭이라 사이트가 이어져 보인다. */
function Shell({ children }) {
  return <div style={shellStyle}>{children}</div>;
}

function Stat({ label, value, tone }) {
  /*
    숫자는 천 단위를 넣고, **이미 글로 만들어 온 값**("0 / 1" 같은)은 그대로 쓴다.
    종전에는 무엇이든 숫자로 바꿔, 목표가 도달 칸이 `-` 로 보였다(2026-11-26 수정).
  */
  const text = typeof value === "string" ? value : formatCount(value || 0);
  return (
    <div style={statStyle}>
      <span style={statValueStyle(tone)}>{text}</span>
      <span style={labelStyle}>{label}</span>
    </div>
  );
}

/**
 * 관심 단지 카드 하나 — 이름 · 지역 · 새 거래 · 메모(바로 고칠 수 있다).
 *
 * <p>메모 칸은 <b>카드 안에 늘 펼쳐 둔다</b>. 모아 놓고 보는 화면이므로 한 번 더 눌러야
 * 보이면 "한눈에" 가 아니다. 빈 메모는 옅은 안내 글만 보여 자리를 적게 쓴다.
 */
function FavoriteCard({
  row,
  onOpen,
  onDrop,
  onKeep,
  onSaveNote,
  onDropTarget,
  onSaveTarget,
  picked,
  pickFull,
  onTogglePick,
}) {
  const [note, setNote] = useState(row.note || "");
  const saved = row.note || "";
  const fresh = (Number(row.trade_new_count) || 0) + (Number(row.rent_new_count) || 0);
  const targetHit = Number(row.target_hit_count) || 0;
  // 목표가를 이 카드에서 바로 고친다 — 열려 있는 동안에만 입력칸을 그린다
  const [editTarget, setEditTarget] = useState(false);
  const [targetBusy, setTargetBusy] = useState(false);
  // ✕ 를 눌렀을 때 바로 지우지 않고 한 번 더 묻는다(아래 주석 참고)
  const [confirmDrop, setConfirmDrop] = useState(false);
  // 메모를 고쳤는지 — 단추를 켤지 끌지를 이 값 하나로 정한다
  const dirty = note !== saved;
  // 별을 끄기 전에 한 번 묻는다 — 메모·목표가가 함께 사라지기 때문이다
  const [confirmUnkeep, setConfirmUnkeep] = useState(false);
  const willLose = Boolean(saved || row.target_amount);

  useEffect(() => {
    setNote(row.note || "");
  }, [row.note]);

  return (
    <article style={picked ? cardOnStyle : cardStyle}>
      <div style={cardHeadStyle}>
        {/*
          **비교할 단지를 여기서 고른다**(2026-12-08). 카드를 누르면 지도로 가 버리므로 고르는
          자리는 따로 있어야 한다. 넷을 채우면 안 고른 칸은 잠근다 — 눌러도 아무 일이 없으면
          고장으로 읽힌다.
        */}
        {onTogglePick && (
          <input
            type="checkbox"
            checked={Boolean(picked)}
            onChange={onTogglePick}
            disabled={!picked && pickFull}
            style={
              !picked && pickFull
                ? { ...checkbox(false, true), opacity: 0.4, cursor: "not-allowed" }
                : checkbox(Boolean(picked), true)
            }
            title={
              picked
                ? "비교에서 빼기"
                : pickFull
                ? "비교는 네 곳까지입니다"
                : "비교할 단지로 고르기"
            }
            aria-label={`${row.apt_nm || row.apt_seq} 비교 대상으로 선택`}
          />
        )}
        <button type="button" style={cardTitleButtonStyle} onClick={onOpen} title="지도에서 보기">
          <span style={cardNameStyle}>{row.apt_nm || row.apt_seq}</span>
          <span style={cardSubStyle}>
            {[row.umd_nm, row.build_year ? `${row.build_year}년 준공` : ""]
              .filter(Boolean)
              .join(" · ") || row.apt_seq}
          </span>
        </button>
        {/*
          **관심은 별로 켜고 끈다**(2026-11-26 사용자 요청). 종전에는 ✕ 였는데, ✕ 는 "닫기" 로
          읽혀 무엇이 사라지는지 분명하지 않았다. 단지 상세의 ★/☆ 와 **같은 기호**로 맞춘다 —
          한 화면에서 담고 다른 화면에서 빼는 일이 많으므로 모양이 같아야 한다.
        */}
        {(onDrop || onKeep) && (
          <button
            type="button"
            style={confirmUnkeep ? starConfirmStyle : onDrop ? starOnStyle : starOffStyle}
            onClick={() => {
              if (onDrop && willLose && !confirmUnkeep) {
                setConfirmUnkeep(true);
                return;
              }
              setConfirmUnkeep(false);
              (onDrop || onKeep)();
            }}
            aria-pressed={Boolean(onDrop)}
            aria-label={onDrop ? "관심에서 제거" : "관심 단지로 담기"}
            title={onDrop ? "관심에서 제거" : "관심 단지로 담기"}
          >
            {onDrop ? "★" : "☆"}
          </button>
        )}
      </div>

      {/*
        **관심에서 제거하면 메모·목표가가 함께 사라진다**(2026-11-26). 지워진 것은 돌려줄 수 없으니
        먼저 무엇이 사라지는지 적고 한 번 더 묻는다. 담아 둔 것이 없으면 묻지 않는다.
      */}
      {confirmUnkeep && (
        <div style={confirmRowStyle}>
          <span style={{ minWidth: 0 }}>
            {[saved ? "메모" : "", row.target_amount ? "목표가" : ""].filter(Boolean).join("와 ")}
            도 함께 지워집니다
          </span>
          <span style={{ flex: 1 }} />
          <button type="button" style={confirmNoStyle} onClick={() => setConfirmUnkeep(false)}>
            취소
          </button>
          <button
            type="button"
            style={confirmYesStyle}
            onClick={() => {
              setConfirmUnkeep(false);
              onDrop();
            }}
          >
            제거
          </button>
        </div>
      )}

      {fresh > 0 && <div style={freshStyle}>담은 뒤 새 거래 {formatCount(fresh)}건</div>}

      {/*
        **목표가.** 닿았으면 노란 띠로 "무슨 거래가 있었는지" 까지 적는다 — 숫자만 띄우면
        다시 단지를 열어 봐야 한다. 정해만 뒀으면 조용한 한 줄로 조건을 되짚어 준다.
        고치는 것은 단지 화면에서 한다(여기서는 끄기만) — 같은 입력칸을 두 곳에 두면
        한쪽만 고쳐질 것이 뻔하다.
      */}
      {/*
        **목표가를 이 자리에서 고친다**(2026-11-26). 종전에는 읽기만 되고 고치려면 지도로 들어가
        단지를 열어야 했다 — 모아 놓고 보는 화면에서 그러면 모아 둔 보람이 없다(메모와 같은 이유).
      */}
      {onSaveTarget && editTarget ? (
        <div style={targetEditStyle}>
          <div style={targetEditHeadStyle}>목표가 알림</div>
          <TargetForm
            initial={row}
            hit={{ count: targetHit, amount: row.target_hit_amount, ymd: row.target_hit_ymd }}
            busy={targetBusy}
            autoFocus
            onSubmit={(payload) => {
              setTargetBusy(true);
              onSaveTarget(payload)
                .then(() => setEditTarget(false))
                .catch(() => {})
                .finally(() => setTargetBusy(false));
            }}
            onCancel={() => setEditTarget(false)}
          />
        </div>
      ) : row.target_amount && confirmDrop ? (
        /*
          **✕ 는 묻고 나서 끈다**(2026-11-26 사용자 지적). 종전에는 누르는 즉시 목표가가
          사라져, 고치려다 잘못 눌렀을 때 되돌릴 길이 없었다(무엇을 적어 뒀는지도 함께 사라진다).
          확인을 한 칸 두면 실수로 지워지지 않는다.
        */
        <div style={confirmRowStyle}>
          <span style={{ minWidth: 0 }}>목표가 알림을 끌까요?</span>
          <span style={{ flex: 1 }} />
          <button type="button" style={confirmNoStyle} onClick={() => setConfirmDrop(false)}>
            취소
          </button>
          <button
            type="button"
            style={confirmYesStyle}
            onClick={() => {
              setConfirmDrop(false);
              onDropTarget();
            }}
          >
            끄기
          </button>
        </div>
      ) : row.target_amount ? (
        <div style={targetHit > 0 ? targetHitRowStyle : targetRowStyle}>
          {/*
            **줄 전체가 "고치기" 다**(2026-11-26 사용자 지적). 종전에는 글과 ✕ 사이에 작은
            "고치기" 글자를 끼워 넣었는데, 자리가 어중간해 무엇을 누르는 단추인지 읽히지 않았고
            ✕ 와 너무 가까웠다. 누를 곳을 넓히면 잘못 누를 일도 준다.
          */}
          <button
            type="button"
            style={onSaveTarget ? targetTextButtonStyle : targetTextStyle}
            onClick={onSaveTarget ? () => setEditTarget(true) : undefined}
            title={onSaveTarget ? "눌러서 목표가 고치기" : undefined}
          >
            {targetHit > 0 ? (
              <>
                🔔 <b>{formatManwonShort(row.target_hit_amount)}</b> 거래
                {row.target_hit_ymd ? ` · ${formatYmdDot(row.target_hit_ymd)}` : ""}
                {targetHit > 1 ? ` (${formatCount(targetHit)}건)` : ""}
              </>
            ) : (
              <>
                🎯 {row.target_kind === "jeonse" ? "전세" : "매매"}{" "}
                {formatManwonShort(row.target_amount)}{" "}
                {row.target_dir === "above" ? "이상" : "이하"}
                {row.target_pyeong ? ` · ${row.target_pyeong}평` : ""}
              </>
            )}
          </button>
          {onDropTarget && (
            <button
              type="button"
              style={targetDropStyle}
              onClick={() => setConfirmDrop(true)}
              title="목표가 알림 끄기"
              aria-label="목표가 알림 끄기"
            >
              ✕
            </button>
          )}
        </div>
      ) : onSaveTarget ? (
        <button type="button" style={targetAddStyle} onClick={() => setEditTarget(true)}>
          🎯 목표가 정하기
        </button>
      ) : null}

      <textarea
        style={noteAreaStyle}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onBlur={() => {
          if (note !== saved) onSaveNote(note);
        }}
        maxLength={1000}
        rows={3}
        placeholder="메모 (예: 햇빛 좋음, 학군 확인)"
        aria-label={`${row.apt_nm || row.apt_seq} 메모`}
      />

      {/*
        **취소·저장은 늘 보인다**(2026-11-26). 처음에는 고친 것이 있을 때만 띄웠는데,
        그러면 타이핑하기 전까지 **단추가 없는 것처럼 보인다**(사용자 지적). 고칠 것이 없을 때는
        흐리게 두어 "지금은 누를 것이 없다" 를 알린다.

        칸을 벗어나면 저장되는 규칙은 **단지 상세와 똑같이** 그대로 둔다(글을 잃지 않는다).
        그래서 취소는 `onMouseDown` 에서 기본 동작을 막아 **저장이 먼저 일어나지 않게** 한 뒤
        원래 내용으로 되돌린다 — 막지 않으면 누르는 순간 blur 가 저장해 버려 취소가 되지 않는다.
      */}
      <div style={noteFootStyle}>
        <span style={noteCountStyle}>{note.length}/1000</span>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          style={dirty ? noteCancelStyle : noteCancelOffStyle}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setNote(saved)}
          disabled={!dirty}
          title={dirty ? "고치던 내용을 되돌립니다" : "고친 내용이 없습니다"}
        >
          취소
        </button>
        <button
          type="button"
          style={dirty ? noteSaveStyle : noteSaveOffStyle}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSaveNote(note)}
          disabled={!dirty}
          title={dirty ? "메모를 저장합니다" : "고친 내용이 없습니다"}
        >
          저장
        </button>
      </div>

      <div style={cardFootStyle}>
        <button type="button" style={openStyle} onClick={onOpen}>
          지도에서 보기
        </button>
      </div>
    </article>
  );
}

const shellStyle = {
  width: "100%",
  maxWidth: "1180px",
  margin: "0 auto",
  padding: "1.6rem 1.2rem 3rem",
  boxSizing: "border-box",
};

const topStyle = {
  ...card,
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "1rem",
  padding: "1.1rem 1.2rem",
};

const profileStyle = { display: "flex", alignItems: "center", gap: "0.8rem", minWidth: 0 };

const avatarStyle = {
  width: "44px",
  height: "44px",
  borderRadius: "50%",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  background: colors.accentSoft,
  border: `1px solid ${colors.accent}`,
  color: colors.accent,
  fontSize: "1.1rem",
  fontWeight: 700,
  flexShrink: 0,
};

const titleStyle = {
  margin: 0,
  fontFamily: "Poppins, Inter, sans-serif",
  fontSize: "1.3rem",
  fontWeight: 700,
  color: colors.text,
};

const subTitleStyle = { margin: "0.2rem 0 0", fontSize: "0.82rem", color: colors.textFaint };

const meNameStyle = { color: colors.textSoft, fontWeight: 600 };

const statRowStyle = { display: "flex", gap: "0.5rem", flexWrap: "wrap" };

const statStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "0.1rem",
  minWidth: "82px",
  padding: "0.5rem 0.75rem",
  borderRadius: "10px",
  background: colors.raised,
  border: `1px solid ${colors.line}`,
};

const statValueStyle = (tone) => ({
  fontSize: "1.15rem",
  fontWeight: 700,
  color: tone === "warn" ? colors.warn : colors.text,
  fontVariantNumeric: "tabular-nums",
});

const sectionStyle = { marginTop: "1.6rem" };

const sectionHeadStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: "0.6rem",
  marginBottom: "0.7rem",
};

const sectionTitleStyle = {
  margin: 0,
  fontFamily: "Poppins, Inter, sans-serif",
  fontSize: "1rem",
  fontWeight: 700,
  color: colors.text,
};

const countStyle = {
  marginLeft: "0.35rem",
  fontSize: "0.82rem",
  fontWeight: 600,
  color: colors.accent,
};

const controlRowStyle = {
  display: "flex",
  gap: "0.3rem",
  flexWrap: "wrap",
  alignItems: "center",
};

const toggleStyle = { ...ghostButton, borderRadius: "999px", fontSize: "0.76rem" };

const toggleOnStyle = {
  ...toggleStyle,
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSolid,
  color: "#ffffff",
  fontWeight: 600,
};

/*
  카드 격자 — 폭에 따라 **열 수가 알아서 바뀐다**(`auto-fill` + `minmax`). 열 수를 고정하면
  좁은 창에서 카드가 짓눌리고 넓은 창에서는 한쪽이 비어 보인다. 미디어 쿼리를 쓸 수 없어
  (이 저장소는 CSS 파일이 없다) 격자 쪽으로 푼다.
*/
const gridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(268px, 1fr))",
  gap: "0.8rem",
};

const cardStyle = {
  ...card,
  display: "flex",
  flexDirection: "column",
  gap: "0.5rem",
  padding: "0.85rem 0.9rem",
};

/*
  **화면 아래에 떠 있는 띠**(고른 개수 + 비교 단추). 지도 패널과 달리 이 화면은 페이지가
  통째로 구르므로 `position: fixed` 로 화면에 붙인다 — 여기서는 **떠 있는 것이 분명해야**
  하므로 테두리와 그림자를 둔다(패널 안에서는 그 반대였다).

  오른쪽 아래에 둔다. 가운데에 두면 카드 두 장을 가린다.
*/
const pickBarStyle = {
  position: "fixed",
  right: "1.1rem",
  bottom: "1.1rem",
  zIndex: 900,
  display: "flex",
  alignItems: "center",
  gap: "0.55rem",
  padding: "0.5rem 0.6rem",
  borderRadius: "12px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
};

const pickCountStyle = { fontSize: "0.78rem", color: colors.textSoft, fontWeight: 600 };

const pickClearStyle = {
  ...ghostButton,
  padding: "0.3rem 0.6rem",
  fontSize: "0.74rem",
  border: "none",
  background: "transparent",
  color: colors.textFaint,
};

const compareOffStyle = { ...ghostButton, padding: "0.36rem 0.95rem", fontSize: "0.78rem" };

const compareOnStyle = { ...primaryButton, padding: "0.36rem 1.05rem", fontSize: "0.78rem" };

// 비교로 고른 카드만 테두리를 밝힌다 — 바탕까지 바꾸면 목록이 알록달록해진다
const cardOnStyle = { ...cardStyle, border: `1px solid ${colors.lineStrong}` };

const cardHeadStyle = { display: "flex", alignItems: "flex-start", gap: "0.5rem" };

const cardTitleButtonStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: "0.15rem",
  padding: 0,
  border: "none",
  background: "transparent",
  textAlign: "left",
  cursor: "pointer",
  fontFamily: "inherit",
};

const cardNameStyle = {
  fontSize: "0.95rem",
  fontWeight: 700,
  color: colors.text,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const cardSubStyle = { fontSize: "0.76rem", color: colors.textFaint };

/*
  관심 별. 담아 뒀으면 노란 ★, 아니면 빈 ☆ 다. 단지 상세의 별과 같은 색·같은 크기로 둔다.
  **뜻을 글자로 받치지 않으므로 `aria-label`·`title` 을 반드시 남길 것** — 화면 낭독기와
  마우스를 올렸을 때의 유일한 설명이다.
*/
const starOffStyle = {
  width: "28px",
  height: "28px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "999px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raised,
  color: colors.textFaint,
  fontSize: "1rem",
  lineHeight: 1,
  fontFamily: "inherit",
  cursor: "pointer",
  flexShrink: 0,
  padding: 0,
};

const starOnStyle = {
  ...starOffStyle,
  border: `1px solid ${colors.warnLine}`,
  background: colors.warnSoft,
  color: colors.warn,
};

// 한 번 더 눌러야 빠지는 상태 — 색으로 "지금 누르면 지워진다" 를 알린다
const starConfirmStyle = {
  ...starOffStyle,
  border: `1px solid ${colors.dangerLine}`,
  background: colors.dangerSoft,
  color: colors.danger,
};

const freshStyle = {
  alignSelf: "flex-start",
  padding: "0.18rem 0.45rem",
  borderRadius: "999px",
  background: colors.warnSoft,
  border: `1px solid ${colors.warnLine}`,
  color: colors.warn,
  fontSize: "0.72rem",
  fontWeight: 600,
};

/*
  목표가 줄. 평소에는 **조용한 테두리 한 줄**이고, 닿았을 때만 노란 톤으로 채운다 —
  늘 노랗게 두면 "도달" 이 눈에 들어오지 않는다(새 거래 배지와 같은 규칙).
*/
const targetRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.4rem",
  padding: "0.28rem 0.5rem",
  borderRadius: "8px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.textSoft,
  fontSize: "0.74rem",
  lineHeight: 1.5,
};

const targetHitRowStyle = {
  ...targetRowStyle,
  border: `1px solid ${colors.warnLine}`,
  background: colors.warnSoft,
  color: colors.warn,
  fontWeight: 600,
};

// 목표가가 없을 때 — 있는 줄과 같은 자리에 같은 크기로 둔다(카드 높이가 들쭉날쭉해지지 않게)
const targetAddStyle = {
  width: "100%",
  padding: "0.28rem 0.5rem",
  borderRadius: "8px",
  border: `1px dashed ${colors.line}`,
  background: "transparent",
  color: colors.textFaint,
  fontSize: "0.74rem",
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
};

const targetEditStyle = {
  padding: "0.5rem 0.55rem 0.55rem",
  borderRadius: "10px",
  border: `1px solid ${colors.accent}`,
  background: colors.raised,
};

const targetEditHeadStyle = {
  fontSize: "0.72rem",
  fontWeight: 600,
  letterSpacing: "0.04em",
  color: colors.textFaint,
  marginBottom: "0.35rem",
};

// 줄 안의 글 영역 — 누를 수 있을 때만 손가락 모양이 된다
const targetTextStyle = {
  border: "none",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  padding: 0,
  textAlign: "left",
  minWidth: 0,
  flex: 1,
};

const targetTextButtonStyle = { ...targetTextStyle, cursor: "pointer" };

const confirmRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  padding: "0.28rem 0.5rem",
  borderRadius: "8px",
  border: `1px solid ${colors.dangerLine}`,
  background: colors.dangerSoft,
  color: colors.danger,
  fontSize: "0.74rem",
};

const confirmNoStyle = {
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  borderRadius: "7px",
  padding: "0.15rem 0.5rem",
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const confirmYesStyle = {
  border: `1px solid ${colors.dangerLine}`,
  background: colors.dangerSoft,
  color: colors.danger,
  borderRadius: "7px",
  padding: "0.15rem 0.5rem",
  fontSize: "0.72rem",
  fontWeight: 700,
  fontFamily: "inherit",
  cursor: "pointer",
};

const targetDropStyle = {
  border: "none",
  background: "transparent",
  color: "inherit",
  opacity: 0.6,
  fontSize: "0.75rem",
  fontFamily: "inherit",
  cursor: "pointer",
  padding: "0 0.1rem",
  flexShrink: 0,
};

// 취소와 저장 사이를 띄운다 — 맞닿아 있으면 잘못 누른다(단지 상세 쪽지와 같은 간격)
const noteFootStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  marginTop: "0.4rem",
};

const noteCountStyle = {
  fontSize: "0.7rem",
  color: colors.textFaint,
  fontVariantNumeric: "tabular-nums",
};

const noteCancelStyle = {
  padding: "0.25rem 0.6rem",
  borderRadius: "8px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.74rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const noteSaveStyle = { ...primaryButton, padding: "0.25rem 0.65rem", fontSize: "0.74rem" };

// 고친 것이 없을 때 — **숨기지 않고 흐리게** 둔다(단추가 없는 줄 알고 찾지 않게)
const noteCancelOffStyle = { ...noteCancelStyle, opacity: 0.45, cursor: "default" };

const noteSaveOffStyle = { ...noteSaveStyle, opacity: 0.45, cursor: "default" };


const noteAreaStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "0.45rem 0.55rem",
  borderRadius: "9px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.text,
  fontSize: "0.79rem",
  fontFamily: "inherit",
  lineHeight: 1.55,
  resize: "vertical",
  outline: "none",
};

const cardFootStyle = { display: "flex", justifyContent: "flex-end" };

const openStyle = { ...primaryButton, padding: "0.3rem 0.7rem", fontSize: "0.75rem" };

const chipWrapStyle = { display: "flex", flexWrap: "wrap", gap: "0.35rem" };

const recentChipStyle = {
  ...ghostButton,
  borderRadius: "999px",
  fontSize: "0.76rem",
  maxWidth: "220px",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  display: "block",
};

const emptyStyle = {
  ...card,
  display: "flex",
  flexDirection: "column",
  gap: "0.35rem",
  padding: "1.6rem 1.2rem",
  fontSize: "0.85rem",
  color: colors.textFaint,
  lineHeight: 1.65,
};

const emptyTitleStyle = { fontSize: "0.95rem", color: colors.text };

const hintStyle = { ...hint };

const errorStyle = {
  marginTop: "1rem",
  padding: "0.6rem 0.8rem",
  borderRadius: "10px",
  background: colors.dangerSoft,
  border: `1px solid ${colors.dangerLine}`,
  color: colors.danger,
  fontSize: "0.82rem",
};

// ── 탭 · 임장 카드 스타일 ──────────────────────────────────────────────────

const tabRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.3rem",
  margin: "0 0 0.9rem",
};

const tabStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.3rem",
  padding: "0.4rem 0.8rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.textSoft,
  fontSize: "0.84rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
};

/*
  **`border` 와 `borderColor` 를 섞지 않는다.** 섞으면 리액트가 다시 그릴 때
  "shorthand 와 충돌한다" 고 경고하고, 색이 남아 있는 경우가 생긴다. 통째로 다시 적는다.
*/
const tabOnStyle = {
  ...tabStyle,
  background: colors.accentSolid,
  border: `1px solid ${colors.accentSolid}`,
  color: "#fff",
};

const tabCountStyle = { fontSize: "0.74rem", fontVariantNumeric: "tabular-nums", opacity: 0.85 };

/** 탭에서 빠진 섹션은 감춘다(지우지 않는다 — 돌아올 때 다시 그리지 않도록). */
const hiddenStyle = { display: "none" };

// 뼈대 — 글자 자리의 옅은 막대와 카드 틀(2026-12-17)
const skeletonBarStyle = { display: "block", borderRadius: "6px", background: colors.raisedHover };
const skeletonCardStyle = {
  ...card,
  display: "flex",
  flexDirection: "column",
  gap: "0.45rem",
  minHeight: "168px",
  padding: "1rem 1.05rem",
  boxSizing: "border-box",
};

const reviewCardStyle = {
  display: "flex",
  flexDirection: "column",
  width: "100%",
  padding: "0.85rem 0.95rem 0.9rem",
  borderRadius: "12px",
  border: `1px solid ${colors.line}`,
  background: colors.surface,
  color: colors.text,
};

/** 카드 본문 — 누르면 지도에서 그 단지를 연다. 테두리·바탕은 카드가 들고 있다. */
const reviewBodyStyle = {
  /*
    **내용을 위에 붙인다**(2026-12-16 사용자 화면에서 확인). 버튼은 키가 늘면 안의 내용을
    **세로 가운데**로 모으므로, 옆 카드보다 짧은 카드는 단지 이름이 아래로 처졌다.
    세로 flex 로 두고 위에서부터 쌓는다.
  */
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-start",
  alignItems: "stretch",
  width: "100%",
  /*
    본문이 남는 높이를 채운다. 한 줄에 선 카드들은 키가 같아지는데, 본문이 짧은 카드는
    수정 단추가 중간에 떠 옆 카드와 줄이 맞지 않았다(2026-12-16 확인).
  */
  flex: "1 0 auto",
  textAlign: "left",
  padding: "0 0 0.6rem",
  border: "none",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  fontFamily: "inherit",
  cursor: "pointer",
};

/** 고치기 단추 줄 — 본문과 선 하나로 가른다(누르는 자리가 다르다는 표시). */
const reviewActionsStyle = {
  display: "flex",
  justifyContent: "flex-end",
  gap: "0.4rem",
  paddingTop: "0.5rem",
  borderTop: `1px solid ${colors.line}`,
};

const reviewHeadStyle = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: "0.5rem",
};
const reviewNameStyle = { fontSize: "1rem", fontWeight: 700, minWidth: 0 };
const reviewAvgStyle = {
  flexShrink: 0,
  fontSize: "0.82rem",
  fontWeight: 700,
  color: colors.warn,
};
const reviewSubStyle = { fontSize: "0.76rem", color: colors.textFaint, marginTop: "0.1rem" };

const reviewListStyle = {
  margin: "0.55rem 0 0",
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: "0.15rem 0.6rem",
};
const reviewRowStyle = { display: "flex", alignItems: "center", gap: "0.35rem" };
const reviewKeyStyle = { margin: 0, fontSize: "0.74rem", color: colors.textFaint, width: "2.4rem" };
const reviewValStyle = { margin: 0 };
const dashStyle = { fontSize: "0.78rem", color: colors.textFaint };

const reviewAskingStyle = {
  margin: "0.35rem 0 0",
  fontSize: "0.78rem",
  fontWeight: 700,
  color: colors.accent,
  overflowWrap: "anywhere",
};
const reviewAgentStyle = { fontWeight: 400, color: colors.textFaint };
/* 호가와 실거래를 견준 줄. 색은 `ASKING_TONE_COLOR` 가 정한다 */
const reviewRefStyle = {
  margin: "0.2rem 0 0",
  fontSize: "0.74rem",
  fontWeight: 600,
  lineHeight: 1.45,
  overflowWrap: "anywhere",
};
/* 무엇과 견줬는지(기간 · 평형) — 둘째 줄로 내려 옅게 */
const reviewRefDetailStyle = {
  display: "block",
  fontSize: "0.68rem",
  fontWeight: 400,
  color: colors.textFaint,
};
const reviewRemarkStyle = {
  margin: "0.55rem 0 0",
  fontSize: "0.8rem",
  color: colors.textSoft,
  lineHeight: 1.5,
};

const reviewFileStyle = {
  margin: "0.4rem 0 0",
  fontSize: "0.74rem",
  color: colors.textFaint,
};
