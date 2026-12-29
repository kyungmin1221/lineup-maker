import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Trash2, Plus, ChevronDown } from 'lucide-react';
import { ensureSignedIn } from '../firebase/auth';
import {
  createLineup,
  findMyLineups,
  getLineup,
  updateLineup,
  deleteLineup,
} from '../firebase/lineupService';
import {
  createLockerRoom,
  findMyLockerRooms,
  deleteLockerRoom,
  archiveLineupRecord,
} from '../firebase/lockerRoomService';
import { makeQuarter, C } from '../constants';
import { trackEvent } from '../lib/analytics';
import Onboarding from '../components/Onboarding';

const CACHE_KEY = 'lineup-maker:my-lineup-id';

function buildEmptyLineup() {
  const quarter = makeQuarter('1쿼터', []);
  return {
    teamName: '',
    squad: [],
    quarters: [{ ...quarter, formations: { base: '4-3-3' } }],
  };
}

export default function MyLineupsPage() {
  const navigate = useNavigate();
  const [myLineups, setMyLineups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [lockerRooms, setLockerRooms] = useState([]);
  const [lockerLoading, setLockerLoading] = useState(true);
  const [creatingLocker, setCreatingLocker] = useState(false);
  const [uid, setUid] = useState(null);
  const [showLineupTip, setShowLineupTip] = useState(false);
  const [showLockerTip, setShowLockerTip] = useState(false);
  const [showAllLineups, setShowAllLineups] = useState(false);
  const [lineupSectionOpen, setLineupSectionOpen] = useState(true);

  const LINEUP_PREVIEW_COUNT = 3;

  const openGuide = () => {
    trackEvent('view_onboarding_again', { from: 'my_footer' });
    setShowGuide(true);
  };

  useEffect(() => {
    (async () => {
      let resolvedUid = null;
      try {
        resolvedUid = await ensureSignedIn();
        setUid(resolvedUid);

        // ownerId 없는 옛 라인업이 캐시되어 있으면 본인 것으로 클레임
        const cachedId = localStorage.getItem(CACHE_KEY);
        if (cachedId) {
          const cached = await getLineup(cachedId);
          if (cached && !cached.ownerId) {
            await updateLineup(cachedId, { ownerId: resolvedUid }).catch(
              () => {}
            );
          }
        }

        const items = await findMyLineups(resolvedUid);
        setMyLineups(items);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }

      // 라커룸은 별도로 로드 (실패해도 라인업에 영향 없음)
      if (!resolvedUid) {
        setLockerLoading(false);
        return;
      }
      try {
        const rooms = await findMyLockerRooms(resolvedUid);
        setLockerRooms(rooms);
      } catch (err) {
        console.error('라커룸 로드 실패:', err);
      } finally {
        setLockerLoading(false);
      }
    })();
  }, []);

  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const uid = await ensureSignedIn();
      const id = await createLineup(buildEmptyLineup(), uid);
      trackEvent('create_lineup');
      navigate(`/edit/${id}`);
    } catch (err) {
      console.error(err);
      setCreating(false);
    }
  };

  const handleDelete = async (lineup) => {
    const label = lineup.teamName || '이름 없는 라인업';
    const ok = window.confirm(
      `"${label}" 라인업을 삭제할까요?\n삭제하면 되돌릴 수 없어요.`
    );
    if (!ok) return;
    try {
      // 팀에 연결된 라인업이면, 지우기 전에 그 안의 기록(골/도움/출석/MVP)을
      // 팀 문서에 보관해서 라인업이 사라져도 팀 통계에서 빠지지 않게 함
      const full = await getLineup(lineup.id);
      if (full?.teamId) {
        await archiveLineupRecord(full.teamId, full).catch(console.error);
      }
      await deleteLineup(lineup.id);
      setMyLineups((prev) => prev.filter((x) => x.id !== lineup.id));
      if (localStorage.getItem(CACHE_KEY) === lineup.id) {
        localStorage.removeItem(CACHE_KEY);
      }
    } catch (err) {
      console.error(err);
      alert('삭제에 실패했습니다.');
    }
  };

  const handleCreateLockerRoom = async () => {
    if (creatingLocker) return;
    setCreatingLocker(true);
    try {
      const currentUid = uid || (await ensureSignedIn());
      const id = await createLockerRoom('새 라커룸', currentUid);
      navigate(`/locker-room/${id}`);
    } catch (err) {
      console.error('라커룸 생성 실패:', err);
      alert('라커룸 생성에 실패했습니다. Firebase 보안 규칙을 확인해주세요.');
      setCreatingLocker(false);
    }
  };

  const handleDeleteLockerRoom = async (room) => {
    const label = room.name || '이름 없는 라커룸';
    const ok = window.confirm(
      `"${label}" 라커룸을 삭제할까요?\n삭제하면 되돌릴 수 없어요.`
    );
    if (!ok) return;
    try {
      await deleteLockerRoom(room.id);
      setLockerRooms((prev) => prev.filter((x) => x.id !== room.id));
    } catch (err) {
      console.error(err);
      alert('삭제에 실패했습니다.');
    }
  };

  return (
    <div style={{ background: C.bg, minHeight: '100vh', color: C.text }}>
      <div
        style={{ maxWidth: 480, margin: '0 auto', padding: '64px 24px 48px' }}
      >
        {/* Hero */}
        <p
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: C.sub,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            marginBottom: 12,
          }}
        >
          Make your LineUp
        </p>
        <h1
          style={{
            fontSize: 56,
            fontWeight: 900,
            color: C.accentSoft,
            lineHeight: 1.05,
            margin: 0,
            letterSpacing: '-0.02em',
          }}
        >
          Lineup Maker
        </h1>
        <p
          style={{
            fontSize: 15,
            lineHeight: 1.6,
            color: C.sub,
            marginTop: 24,
            marginBottom: 32,
          }}
        >
          포메이션을 직접 짜고,
          <br />
          링크 하나로 팀원들에게 공유하세요.
        </p>

        {/* Primary CTA */}
        <button
          onClick={handleCreate}
          disabled={creating}
          style={{
            width: '100%',
            background: C.accent,
            color: C.accentInk,
            border: 'none',
            borderRadius: 14,
            padding: '20px 24px',
            fontSize: 17,
            fontWeight: 700,
            cursor: creating ? 'wait' : 'pointer',
            transition: 'transform 0.15s, background 0.15s',
            opacity: creating ? 0.7 : 1,
          }}
          onMouseDown={(e) => (e.currentTarget.style.transform = 'scale(0.98)')}
          onMouseUp={(e) => (e.currentTarget.style.transform = 'scale(1)')}
          onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
        >
          {creating ? '생성 중...' : '라인업 만들기'}
        </button>
        <p
          style={{
            fontSize: 12,
            color: C.muted,
            textAlign: 'center',
            marginTop: 12,
            marginBottom: 0,
          }}
        >
          가입 없이 바로 시작 · 라인업은 자동 저장됩니다
        </p>

        {/* My Lineups List */}
        {(loading || myLineups.length > 0) && (
          <div style={{ marginTop: 48 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: showLineupTip ? 8 : 12,
                cursor: 'pointer',
              }}
              onClick={() => setLineupSectionOpen((v) => !v)}
            >
              <h2
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: C.text,
                  margin: 0,
                }}
              >
                나의 라인업
              </h2>
              <button
                onClick={(e) => { e.stopPropagation(); setShowLineupTip((v) => !v); }}
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: showLineupTip ? C.blue : C.raised,
                  border: `1px solid ${showLineupTip ? C.blue : C.borderMid}`,
                  color: showLineupTip ? '#fff' : C.muted,
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  transition: 'all 0.15s',
                  lineHeight: 1,
                }}
              >
                ?
              </button>
              <ChevronDown
                size={16}
                color={C.sub}
                style={{
                  flexShrink: 0,
                  transform: lineupSectionOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                  transition: 'transform 0.2s',
                }}
              />
            </div>
            {showLineupTip && (
              <p
                style={{
                  fontSize: 12,
                  color: C.sub,
                  margin: '0 0 12px',
                  padding: '10px 14px',
                  background: C.raised,
                  borderRadius: 10,
                  lineHeight: 1.6,
                }}
              >
                경기별로 만든 라인업 목록이에요. 쿼터별 선수 배치와 움직임을
                저장하고 링크로 팀원들에게 공유할 수 있어요.
              </p>
            )}
            {lineupSectionOpen && loading ? (
              <div
                style={{
                  background: C.surface,
                  borderRadius: 12,
                  padding: '16px 20px',
                  fontSize: 13,
                  color: C.muted,
                }}
              >
                불러오는 중...
              </div>
            ) : lineupSectionOpen ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(showAllLineups ? myLineups : myLineups.slice(0, LINEUP_PREVIEW_COUNT)).map((lu) => (
                  <div
                    key={lu.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/edit/${lu.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/edit/${lu.id}`);
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      background: C.surface,
                      border: `1px solid ${C.border}`,
                      borderRadius: 12,
                      padding: '12px 12px 12px 20px',
                      color: C.text,
                      fontSize: 16,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'border-color 0.15s, background 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = C.borderMid;
                      e.currentTarget.style.background = C.raised;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = C.border;
                      e.currentTarget.style.background = C.surface;
                    }}
                  >
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        color: lu.teamName ? C.text : C.muted,
                      }}
                    >
                      {lu.teamName || '이름 없는 라인업'}
                    </span>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexShrink: 0,
                        marginLeft: 12,
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 13,
                          fontWeight: 500,
                          color: C.sub,
                        }}
                      >
                        열기
                        <ArrowRight size={14} />
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(lu);
                        }}
                        aria-label="라인업 삭제"
                        title="라인업 삭제"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 32,
                          height: 32,
                          background: 'transparent',
                          border: 'none',
                          borderRadius: 8,
                          color: '#c43f3f',
                          cursor: 'pointer',
                          transition: 'color 0.15s, background 0.15s',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.color = '#c43f3f';
                          e.currentTarget.style.background =
                            'rgba(7, 7, 7, 0.1)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.color = '#c43f3f';
                          e.currentTarget.style.background = 'transparent';
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
                {myLineups.length > LINEUP_PREVIEW_COUNT && (
                  <button
                    onClick={() => setShowAllLineups((v) => !v)}
                    style={{
                      width: '100%',
                      background: 'transparent',
                      border: `1px dashed ${C.borderMid}`,
                      borderRadius: 12,
                      padding: '12px',
                      fontSize: 13,
                      fontWeight: 600,
                      color: C.sub,
                      cursor: 'pointer',
                      transition: 'border-color 0.15s, color 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = C.blueBright;
                      e.currentTarget.style.color = C.blueBright;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = C.borderMid;
                      e.currentTarget.style.color = C.sub;
                    }}
                  >
                    {showAllLineups
                      ? '접기'
                      : `더 보기 (+${myLineups.length - LINEUP_PREVIEW_COUNT}개)`}
                  </button>
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* 라커룸 섹션 */}
        <div style={{ marginTop: 48 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginBottom: showLockerTip ? 8 : 12,
            }}
          >
            <h2
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: C.text,
                margin: 0,
              }}
            >
              라커룸
            </h2>
            <button
              onClick={() => setShowLockerTip((v) => !v)}
              style={{
                width: 16,
                height: 16,
                borderRadius: '50%',
                background: showLockerTip ? C.blue : C.raised,
                border: `1px solid ${showLockerTip ? C.blue : C.borderMid}`,
                color: showLockerTip ? '#fff' : C.muted,
                fontSize: 10,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                transition: 'all 0.15s',
                lineHeight: 1,
              }}
            >
              ?
            </button>
          </div>
          {showLockerTip && (
            <p
              style={{
                fontSize: 12,
                color: C.sub,
                margin: '0 0 12px',
                padding: '10px 14px',
                background: C.raised,
                borderRadius: 10,
                lineHeight: 1.6,
              }}
            >
              팀 선수단을 저장해두는 곳이에요. 새 라인업을 만들 때 라커룸에서
              선수를 한 번에 불러올 수 있어요.
            </p>
          )}
          {lockerLoading ? (
            <div
              style={{
                background: C.surface,
                borderRadius: 12,
                padding: '16px 20px',
                fontSize: 13,
                color: C.muted,
              }}
            >
              불러오는 중...
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {lockerRooms.map((room) => (
                <div
                  key={room.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/locker-room/${room.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/locker-room/${room.id}`);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: C.surface,
                    border: `1px solid ${C.border}`,
                    borderRadius: 12,
                    padding: '12px 12px 12px 20px',
                    color: C.text,
                    cursor: 'pointer',
                    transition: 'border-color 0.15s, background 0.15s',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = C.borderMid;
                    e.currentTarget.style.background = C.raised;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = C.border;
                    e.currentTarget.style.background = C.surface;
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: 16,
                        fontWeight: 600,
                        color: room.name ? C.text : C.muted,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        display: 'block',
                      }}
                    >
                      {room.name || '이름 없는 라커룸'}
                    </span>
                    <span style={{ fontSize: 12, color: C.muted }}>
                      {room.players.length}명
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexShrink: 0,
                      marginLeft: 12,
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 13,
                        fontWeight: 500,
                        color: C.sub,
                      }}
                    >
                      열기 <ArrowRight size={14} />
                    </span>
                    {room.ownerId === uid && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLockerRoom(room);
                        }}
                        aria-label="라커룸 삭제"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 32,
                          height: 32,
                          background: 'transparent',
                          border: 'none',
                          borderRadius: 8,
                          color: '#c43f3f',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <button
                onClick={handleCreateLockerRoom}
                disabled={creatingLocker}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  width: '100%',
                  background: 'transparent',
                  border: `1px dashed ${C.borderMid}`,
                  borderRadius: 12,
                  padding: '14px',
                  fontSize: 14,
                  fontWeight: 600,
                  color: C.sub,
                  cursor: creatingLocker ? 'wait' : 'pointer',
                  transition: 'border-color 0.15s, color 0.15s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = C.blueBright;
                  e.currentTarget.style.color = C.blueBright;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = C.borderMid;
                  e.currentTarget.style.color = C.sub;
                }}
              >
                <Plus size={15} />
                {creatingLocker ? '생성 중...' : '라커룸 만들기'}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ textAlign: 'center', marginTop: 56 }}>
          <button
            onClick={openGuide}
            style={{
              background: 'none',
              border: 'none',
              color: C.sub,
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              padding: '4px 8px',
              textDecoration: 'underline',
              textUnderlineOffset: 3,
            }}
          >
            서비스 소개
          </button>
          <p
            style={{
              fontSize: 12,
              color: C.muted,
              marginTop: 12,
              marginBottom: 0,
            }}
          ></p>
        </div>
      </div>

      {showGuide && <Onboarding onComplete={() => setShowGuide(false)} />}
    </div>
  );
}
