import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import Header from '../components/Header';
import QuarterTabs from '../components/QuarterTabs';
import FormationChips from '../components/FormationChips';
import Pitch from '../components/Pitch';
import AnimBar from '../components/AnimBar';
import ScenarioTabs from '../components/ScenarioTabs';
import Bench from '../components/Bench';
import Comments from '../components/Comments';
import Toast from '../components/Toast';
import { useLineup } from '../hooks/useLineup';
import { useToast } from '../hooks/useToast';
import {
  getLineup,
  updateLineup,
  addComment as saveComment,
  deleteComment as removeComment,
  subscribeToLineup,
  getOrCreateEditToken,
} from '../firebase/lineupService';
import { findMyLockerRooms } from '../firebase/lockerRoomService';
import { ensureSignedIn } from '../firebase/auth';
import { trackEvent } from '../lib/analytics';
import { C, nextId } from '../constants';
import { Share } from '@apps-in-toss/web-framework';

const CACHE_KEY = 'lineup-maker:my-lineup-id';

// 옛 nextId 버그로 인한 squad 중복 ID 자동 복구
function dedupeSquadIds(squad) {
  if (!Array.isArray(squad)) return { squad, changed: false };
  const seen = new Set();
  let changed = false;
  const cleaned = squad.map((p) => {
    if (seen.has(p.id)) {
      changed = true;
      return { ...p, id: nextId() };
    }
    seen.add(p.id);
    return p;
  });
  return { squad: cleaned, changed };
}

export default function CreatePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [initialData, setInitialData] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [isOwner, setIsOwner] = useState(false);

  // 진입 시 로그인 보장 + 라인업 로드
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const urlToken = searchParams.get('token');
        // EntryPage가 방금 만든 라인업이면 데이터를 state로 이미 들고 있으므로
        // 같은 문서를 또 조회하는 Firestore 왕복을 생략
        const preloaded = location.state?.initialData;
        const skipFetch = preloaded && preloaded.id === id;
        const [uid, data] = await Promise.all([
          ensureSignedIn(),
          skipFetch ? Promise.resolve(preloaded) : getLineup(id),
        ]);
        if (cancelled) return;
        if (!data) {
          // 캐시된 id가 삭제된 라인업을 가리키고 있으면 지워서, 다음 방문 때
          // EntryPage가 같은 죽은 id로 계속 리다이렉트하는 걸 막음
          if (localStorage.getItem(CACHE_KEY) === id) localStorage.removeItem(CACHE_KEY);
          setLoadError(true);
          return;
        }
        const ownerMatch = !data.ownerId || data.ownerId === uid;
        const tokenMatch = urlToken && data.editToken && urlToken === data.editToken;
        // 소유자도 아니고 토큰도 맞지 않으면 진입 차단
        if (!ownerMatch && !tokenMatch) {
          // 캐시가 안 지워지면 '/' → 이 라인업으로 리다이렉트 → 여기서 다시 '/'로
          // 튕기는 무한 루프에 빠짐
          if (localStorage.getItem(CACHE_KEY) === id) localStorage.removeItem(CACHE_KEY);
          navigate('/', { replace: true });
          return;
        }
        if (ownerMatch) {
          // ownerId 없는 옛 라인업은 현재 사용자 것으로 클레임
          if (!data.ownerId) {
            await updateLineup(id, { ownerId: uid }).catch(() => {});
            data.ownerId = uid;
          }
          // squad 중복 ID 복구 (있을 경우 Firestore에도 즉시 반영)
          const dedup = dedupeSquadIds(data.squad);
          if (dedup.changed) {
            data.squad = dedup.squad;
            await updateLineup(id, { squad: dedup.squad }).catch(console.error);
          }
          setIsOwner(true);
        }
        localStorage.setItem(CACHE_KEY, id);
        setInitialData({ ...data, _uid: uid });
      } catch (err) {
        console.error(err);
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, navigate, searchParams, location.state]);

  if (loadError) {
    return (
      <div style={{ background: C.bg, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, fontWeight: 800, color: C.blueLight, marginBottom: 8 }}>404</div>
          <div style={{ fontSize: 14, color: C.muted, marginBottom: 20 }}>라인업을 찾을 수 없습니다.</div>
          <button
            onClick={() => navigate('/my')}
            style={{
              background: C.accent, color: C.accentInk, border: 'none',
              borderRadius: 999, padding: '10px 20px', fontSize: 13, fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            내 라인업으로 이동
          </button>
        </div>
      </div>
    );
  }

  if (!initialData) {
    return (
      <div style={{ background: C.bg, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 14, color: C.muted }}>불러오는 중...</div>
      </div>
    );
  }

  return <Editor id={id} initialData={initialData} isOwner={isOwner} uid={initialData._uid} />;
}

function Editor({ id, initialData, isOwner, uid }) {
  const [editingTeam, setEditingTeam] = useState(false);
  const [showLockerModal, setShowLockerModal] = useState(false);
  const { toast, showToast } = useToast();

  const {
    teamName, setTeamName,
    record,
    squad, quarters, activeIdx, setActiveIdx,
    phase, setPhase,
    scenarios, activeScenarioIdx, switchScenario,
    animStepIdx, setAnimStepIdx, animSteps,
    quarter, bench, displayPlayers, displayOpponents, displayBall,
    showOpponents, setShowOpponents,
    addToPitch, removeFromPitch, dragPlayer, setPlayerLabel, applyFormation,
    deleteFromSquad, addPlayer, importPlayers,
    addQuarter, removeQuarter,
    initAnimSteps, addAnimStep, removeAnimStep,
    addScenario, removeScenario, renameScenario,
    dragOpponent, dragBall,
    addComment, deleteComment, syncRemoteComments,
  } = useLineup(initialData);

  const [isPlaying, setIsPlaying] = useState(false);

  const handleSetPhase = useCallback((newPhase) => {
    if (newPhase === 'move') initAnimSteps();
    setIsPlaying(false);
    setPhase(newPhase);
  }, [initAnimSteps, setPhase]);

  // 애니메이션 타이머
  useEffect(() => {
    if (!isPlaying || phase !== 'move') return;
    if (animSteps.length < 2) { setIsPlaying(false); return; }
    const timer = setInterval(() => {
      setAnimStepIdx((prev) => {
        const next = prev + 1;
        if (next >= animSteps.length) { setIsPlaying(false); return 0; }
        return next;
      });
    }, 1200);
    return () => clearInterval(timer);
  }, [isPlaying, phase, animSteps.length, setAnimStepIdx]);

  // 친구 댓글을 실시간으로 동기화
  useEffect(() => {
    const unsub = subscribeToLineup(id, (remote) => {
      if (remote?.quarters) syncRemoteComments(remote.quarters);
    });
    return unsub;
  }, [id, syncRemoteComments]);

  // 라인업 변경 시 1초 후 자동 저장
  useEffect(() => {
    const timer = setTimeout(() => {
      updateLineup(id, { teamName, squad, quarters, record }).catch(console.error);
    }, 1000);
    return () => clearTimeout(timer);
  }, [id, teamName, squad, quarters, record]);

  const isTossApp = window.location.hostname.includes('tossmini.com');

  // 편집 링크 공유 (소유자 전용)
  const handleShareEdit = async () => {
    try {
      const token = await getOrCreateEditToken(id);
      if (isTossApp) {
        const tossLink = await Share.createLink({ path: `intoss://lineupmaker/edit/${id}?token=${token}`, ogImageUrl: 'https://lineup-maker-tau.vercel.app/og-image.png' });
        await Share.sendMessage({ message: `${teamName} 라인업 편집\n${tossLink}` });
        trackEvent('share_edit_link', { method: 'toss' });
      } else {
        const webLink = `${window.location.origin}/edit/${id}?token=${token}`;
        await navigator.clipboard.writeText(webLink);
        showToast('편집 링크가 복사됐어요!');
        trackEvent('share_edit_link', { method: 'clipboard' });
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error(err);
      showToast('오류가 발생했습니다.');
    }
  };

  // 공유 버튼: 뷰 링크 공유
  const handleShare = async () => {
    try {
      // 공유 전 현재 상태(showOpponents 포함)를 Firebase에 강제 저장
      // showOpponents를 top-level에도 저장 (구버전 ViewPage 하위 호환)
      const currentShowOpponents = quarters[activeIdx]?.showOpponents ?? true;
      await updateLineup(id, { teamName, squad, quarters, showOpponents: currentShowOpponents });
      if (isTossApp) {
        const tossLink = await Share.createLink({ path: `intoss://lineupmaker/view/${id}`, ogImageUrl: 'https://lineup-maker-tau.vercel.app/og-image.png' });
        await Share.sendMessage({ message: `${teamName} 라인업\n${tossLink}` });
        trackEvent('share_lineup', { method: 'toss' });
      } else {
        const webLink = `${window.location.origin}/view/${id}`;
        await navigator.clipboard.writeText(webLink);
        showToast('링크가 복사됐어요!');
        trackEvent('share_lineup', { method: 'clipboard' });
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error(err);
      showToast('오류가 발생했습니다.');
    }
  };

  const handleImportFromLockerRoom = (players) => {
    setShowLockerModal(false);
    if (players.length === 0) return;
    importPlayers(players);
    showToast(`${players.length}명을 대기선수로 불러왔어요!`);
  };

  // 작성자 댓글: 로컬 + Firestore 동시 저장
  const handleAddComment = async (name, text) => {
    addComment(name, text);
    await saveComment(id, activeIdx, { name, text }).catch(console.error);
    trackEvent('add_comment', { role: 'owner' });
  };

  const handleDeleteComment = async (commentIdx) => {
    deleteComment(commentIdx);
    await removeComment(id, activeIdx, commentIdx).catch(console.error);
  };

  return (
    <div style={{ background: C.bg, minHeight: '100%', color: C.text }}>
      <div style={{ maxWidth: 480, margin: '0 auto' }}>
        <Header
          teamName={teamName} setTeamName={setTeamName}
          editingTeam={editingTeam} setEditingTeam={setEditingTeam}
          onShare={handleShare} readOnly={false}
          onShareEdit={isOwner ? handleShareEdit : undefined}
        />

        <QuarterTabs
          quarters={quarters} activeIdx={activeIdx} setActiveIdx={setActiveIdx}
          addQuarter={addQuarter} removeQuarter={removeQuarter} readOnly={false}
        />

        {phase !== 'move' && (
          <FormationChips
            activeFormation={quarter.formations?.base}
            onApply={applyFormation}
          />
        )}

        {phase === 'move' && (
          <>
            <ScenarioTabs
              scenarios={scenarios}
              activeIdx={activeScenarioIdx}
              onSwitch={(idx) => { switchScenario(idx); setIsPlaying(false); initAnimSteps(); }}
              onAdd={() => { addScenario(); setIsPlaying(false); }}
              onRemove={removeScenario}
              onRename={renameScenario}
            />
            <AnimBar
              steps={animSteps}
              activeIdx={animStepIdx}
              onSetIdx={setAnimStepIdx}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onAddStep={addAnimStep}
              onRemoveStep={removeAnimStep}
              readOnly={false}
            />
          </>
        )}

        <Pitch
          placedPlayers={displayPlayers} squad={squad}
          onDrag={dragPlayer} onRemove={removeFromPitch}
          onLabelChange={setPlayerLabel}
          readOnly={false}
          phase={phase} setPhase={handleSetPhase}
          formation={quarter.formations?.[phase]}
          opponents={displayOpponents}
          ball={displayBall}
          onDragOpponent={dragOpponent}
          onDragBall={dragBall}
          showOpponents={showOpponents}
          onToggleOpponents={() => {
            const newVal = !showOpponents;
            setShowOpponents(newVal);
            // debounce에 의존하지 않고 즉시 저장 (share sheet 열림으로 타이머가 취소될 수 있음)
            const updatedQuarters = quarters.map((q, i) =>
              i !== activeIdx ? q : { ...q, showOpponents: newVal }
            );
            // top-level showOpponents도 저장 (구버전 ViewPage 하위 호환)
            updateLineup(id, { quarters: updatedQuarters, showOpponents: newVal }).catch(console.error);
          }}
        />

        <div style={{ margin: '20px 24px 0', height: 1, background: C.border }} />

        {/* 라커룸에서 불러오기 */}
        <div style={{ padding: '16px 24px 0', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            onClick={() => setShowLockerModal(true)}
            style={{
              fontSize: 12, fontWeight: 600, color: C.sub,
              background: 'transparent', border: `1px solid ${C.border}`,
              borderRadius: 99, padding: '5px 12px',
              cursor: 'pointer', transition: 'border-color 0.15s, color 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = C.borderMid; e.currentTarget.style.color = C.text; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.sub; }}
          >
            라커룸에서 불러오기
          </button>
        </div>

        <Bench
          bench={bench} onAddToPitch={addToPitch}
          onDeleteFromSquad={deleteFromSquad} onAddPlayer={addPlayer} readOnly={false}
        />

        <div style={{ margin: '20px 24px 0', height: 1, background: C.border }} />

        <Comments
          quarter={quarter}
          onAddComment={handleAddComment}
          canDelete
          onDeleteComment={handleDeleteComment}
        />
      </div>

      <Toast message={toast} />

      {showLockerModal && (
        <LockerRoomModal
          uid={uid}
          onSelect={handleImportFromLockerRoom}
          onClose={() => setShowLockerModal(false)}
        />
      )}

    </div>
  );
}

const POS_COLOR = { GK: '#f59e0b', DF: '#3b82f6', MF: '#10b981', ST: '#ef4444' };

function LockerRoomModal({ uid, onSelect, onClose }) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [checkedIds, setCheckedIds] = useState(new Set());

  useEffect(() => {
    if (!uid) { setLoading(false); return; }
    findMyLockerRooms(uid)
      .then(r => setRooms(r))
      .catch(err => console.error('라커룸 목록 로드 실패:', err))
      .finally(() => setLoading(false));
  }, [uid]);

  const handleRoomClick = (room) => {
    setSelectedRoom(room);
    setCheckedIds(new Set());
  };

  const togglePlayer = (id) => {
    setCheckedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allChecked = selectedRoom && checkedIds.size === selectedRoom.players.length;
  const toggleAll = () => {
    if (allChecked) setCheckedIds(new Set());
    else setCheckedIds(new Set(selectedRoom.players.map(p => p.id)));
  };

  const handleConfirm = () => {
    onSelect(selectedRoom.players.filter(p => checkedIds.has(p.id)));
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 200, padding: '0 24px',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 400,
          background: C.surface,
          borderRadius: 20,
          padding: '24px 24px 20px',
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 헤더 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          {selectedRoom && (
            <button
              onClick={() => setSelectedRoom(null)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '2px 4px 2px 0', color: C.muted, display: 'flex', alignItems: 'center',
              }}
            >
              ←
            </button>
          )}
          <p style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0, flex: 1 }}>
            {selectedRoom ? selectedRoom.name || '이름 없는 라커룸' : '라커룸에서 불러오기'}
          </p>
          {selectedRoom && (
            <button
              onClick={toggleAll}
              style={{
                fontSize: 12, fontWeight: 600,
                color: allChecked ? C.blueBright : C.muted,
                background: 'none', border: 'none', cursor: 'pointer', padding: 0,
              }}
            >
              {allChecked ? '전체 해제' : '전체 선택'}
            </button>
          )}
        </div>

        {/* 콘텐츠 */}
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {!selectedRoom ? (
            /* 1단계: 라커룸 목록 */
            loading ? (
              <p style={{ fontSize: 14, color: C.muted }}>불러오는 중...</p>
            ) : rooms.length === 0 ? (
              <p style={{ fontSize: 14, color: C.muted }}>저장된 라커룸이 없어요. 먼저 라커룸을 만들어보세요.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {rooms.map(r => (
                  <button
                    key={r.id}
                    onClick={() => handleRoomClick(r)}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      background: C.raised, border: `1px solid ${C.border}`,
                      borderRadius: 12, padding: '14px 18px',
                      color: C.text, fontSize: 15, fontWeight: 600,
                      cursor: 'pointer', textAlign: 'left',
                      transition: 'border-color 0.15s',
                    }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = C.borderMid}
                    onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
                  >
                    <span>{r.name || '이름 없는 라커룸'}</span>
                    <span style={{ fontSize: 13, color: C.muted, fontWeight: 500 }}>{r.players.length}명 →</span>
                  </button>
                ))}
              </div>
            )
          ) : (
            /* 2단계: 선수 선택 */
            selectedRoom.players.length === 0 ? (
              <p style={{ fontSize: 14, color: C.muted }}>등록된 선수가 없어요.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {selectedRoom.players.map(p => {
                  const checked = checkedIds.has(p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() => togglePlayer(p.id)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 12,
                        background: checked ? `${C.blue}18` : C.raised,
                        border: `1px solid ${checked ? C.blue : C.border}`,
                        borderRadius: 12, padding: '12px 14px',
                        cursor: 'pointer', textAlign: 'left',
                        transition: 'background 0.12s, border-color 0.12s',
                      }}
                    >
                      {/* 체크박스 */}
                      <div style={{
                        width: 20, height: 20, borderRadius: 6, flexShrink: 0,
                        border: `2px solid ${checked ? C.blue : C.border}`,
                        background: checked ? C.blue : 'transparent',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        transition: 'background 0.12s, border-color 0.12s',
                      }}>
                        {checked && <span style={{ color: '#fff', fontSize: 12, lineHeight: 1 }}>✓</span>}
                      </div>
                      {/* 등번호 */}
                      {p.number && p.number !== '-' && (
                        <span style={{ fontSize: 12, color: C.muted, fontWeight: 600, minWidth: 20, textAlign: 'right' }}>
                          {p.number}
                        </span>
                      )}
                      {/* 이름 */}
                      <span style={{ fontSize: 14, fontWeight: 600, color: C.text, flex: 1 }}>
                        {p.name}
                      </span>
                      {/* 포지션 뱃지 */}
                      {p.position && p.position !== '-' && (
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: '2px 7px',
                          borderRadius: 6, flexShrink: 0,
                          background: `${POS_COLOR[p.position] || C.muted}22`,
                          color: POS_COLOR[p.position] || C.muted,
                        }}>
                          {p.position}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )
          )}
        </div>

        {/* 2단계 하단 버튼 */}
        {selectedRoom && (
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button
              onClick={onClose}
              style={{
                flex: 1, padding: '11px 0', borderRadius: 12,
                border: `1px solid ${C.border}`, background: C.raised,
                color: C.muted, fontSize: 14, fontWeight: 600, cursor: 'pointer',
              }}
            >
              취소
            </button>
            <button
              onClick={handleConfirm}
              disabled={checkedIds.size === 0}
              style={{
                flex: 2, padding: '11px 0', borderRadius: 12,
                border: 'none',
                background: checkedIds.size > 0 ? C.blue : C.raised,
                color: checkedIds.size > 0 ? '#fff' : C.muted,
                fontSize: 14, fontWeight: 700, cursor: checkedIds.size > 0 ? 'pointer' : 'default',
                transition: 'background 0.15s, color 0.15s',
              }}
            >
              {checkedIds.size > 0 ? `${checkedIds.size}명 불러오기` : '선수를 선택하세요'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
