import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, X, Check, ArrowRight, Share2, ChevronDown, Pencil, Camera } from 'lucide-react';
import { C, nextId } from '../constants';
import { subscribeToLockerRoom, updateLockerRoom, joinLockerRoom, addMatch, deleteMatch, updateMatch, startNewSeason, renamePastSeason } from '../firebase/lockerRoomService';
import { subscribeToTeamLineups } from '../firebase/lineupService';
import { aggregateTeamRecords, adjustArchivedStat } from '../lib/teamStats';
import { ensureSignedIn } from '../firebase/auth';
import { useToast } from '../hooks/useToast';
import Toast from '../components/Toast';
import { Share, Device } from '@apps-in-toss/web-framework';
import { Stepper } from '../components/MatchRecord';

const POSITION_COLORS = { GK: '#f59e0b', DF: '#3b82f6', MF: '#10b981', ST: '#ef4444' };
const POSITIONS = ['GK', 'DF', 'MF', 'ST'];

function sortPlayersByNumber(players) {
  return [...players].sort((a, b) => {
    const na = (a.number && a.number !== '-') ? parseInt(a.number, 10) : Infinity;
    const nb = (b.number && b.number !== '-') ? parseInt(b.number, 10) : Infinity;
    return na - nb;
  });
}


const TABS = [
  { key: 'players', label: '선수단' },
  { key: 'lineups', label: '라인업' },
  { key: 'stats', label: '기록' },
];

export default function LockerRoomPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState('');
  const [players, setPlayers] = useState([]);
  const [ownerId, setOwnerId] = useState(null);
  const [memberIds, setMemberIds] = useState([]);
  const [archivedRecord, setArchivedRecord] = useState({});
  const [statsBaseline, setStatsBaseline] = useState({});
  const [matches, setMatches] = useState([]);
  const [pastSeasons, setPastSeasons] = useState([]);
  const [showNewSeasonModal, setShowNewSeasonModal] = useState(false);
  const [renamingSeasonId, setRenamingSeasonId] = useState(null);
  const [uid, setUid] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editNumber, setEditNumber] = useState('');
  const [editPosition, setEditPosition] = useState('');
  const [newName, setNewName] = useState('');
  const [newNumber, setNewNumber] = useState('');
  const { toast, showToast } = useToast();
  const skipNextSave = useRef(false);
  // 페이지 진입 시점의 tab 파라미터만 고정 캡처 — 이후 탭 클릭으로 URL이
  // 바뀌어도 이 값은 그대로라, "공유 링크로 들어왔는지"와 "안에서 탭을
  // 눌러 기록 탭으로 이동했는지"를 구분할 수 있음
  const [entryTab] = useState(() => searchParams.get('tab'));
  const isSharedRecordView = entryTab === 'stats';
  const [tab, setTab] = useState(
    TABS.some((t) => t.key === entryTab) ? entryTab : 'players'
  );
  const [teamLineups, setTeamLineups] = useState([]);
  const [lineupsState, setLineupsState] = useState('idle'); // 'idle' | 'loading' | 'loaded'
  const [profilePlayerId, setProfilePlayerId] = useState(null);
  const [seasonKey, setSeasonKey] = useState('current');
  const needsLineups = tab !== 'players' || !!profilePlayerId;

  // 로그인(익명) 식별 — 합류 여부·삭제 권한 판단에 사용
  useEffect(() => {
    ensureSignedIn().then(setUid).catch(() => {});
  }, []);

  // 라커룸 실시간 구독 — 다른 관리자의 변경이나 자기 자신의 저장 결과가 즉시 반영됨
  useEffect(() => {
    const unsub = subscribeToLockerRoom(id, (data) => {
      if (!data) { navigate('/my', { replace: true }); return; }
      skipNextSave.current = true;
      setName(data.name || '');
      setPlayers(data.players || []);
      setOwnerId(data.ownerId || null);
      setMemberIds(data.memberIds || []);
      setArchivedRecord(data.archivedRecord || {});
      setStatsBaseline(data.statsBaseline || {});
      setMatches(data.matches || []);
      setPastSeasons(data.pastSeasons || []);
      setLoaded(true);
    });
    return unsub;
  }, [id, navigate]);

  // 페이지 타이틀 동적 업데이트 — 네이티브 공유 시 "lineupmaker" 대신 팀이름이 나오도록
  useEffect(() => {
    if (!name) return;
    document.title = `${name} 팀기록`;
    return () => { document.title = 'lineupmaker'; };
  }, [name]);

  // 선수 목록 자동 저장 (구독이 되돌려준 갱신은 다시 저장하지 않음)
  useEffect(() => {
    if (!loaded) return;
    if (skipNextSave.current) { skipNextSave.current = false; return; }
    const timer = setTimeout(() => {
      updateLockerRoom(id, { players }).catch(console.error);
    }, 800);
    return () => clearTimeout(timer);
  }, [id, players, loaded]);

  // "라인업"/"기록" 탭에 있는 동안만 팀 라인업을 실시간 구독
  useEffect(() => {
    if (!needsLineups) return;
    setLineupsState('loading');
    const unsub = subscribeToTeamLineups(id, (items) => {
      setTeamLineups(items);
      setLineupsState('loaded');
    });
    return unsub;
  }, [needsLineups, id]);

  const handleNameBlur = () => {
    updateLockerRoom(id, { name }).catch(console.error);
  };

  // 경기 기록 추가/삭제 — 실시간 구독이 matches를 다시 채워주므로 별도 setState 불필요
  const handleAddMatch = async (match) => {
    try {
      await addMatch(id, match);
    } catch (err) {
      console.error(err);
      showToast('경기 기록 추가에 실패했습니다.');
    }
  };

  const handleDeleteMatch = async (matchId) => {
    try {
      await deleteMatch(id, matchId);
    } catch (err) {
      console.error(err);
      showToast('삭제에 실패했습니다.');
    }
  };

  const handleUpdateMatch = async (match) => {
    try {
      await updateMatch(id, match);
    } catch (err) {
      console.error(err);
      showToast('경기 기록 수정에 실패했습니다.');
    }
  };

  const handleStartNewSeason = async (label) => {
    setShowNewSeasonModal(false);
    try {
      const rawStats = aggregateTeamRecords(players, teamLineups, archivedRecord, statsBaseline);
      const finalStats = {};
      const newBaseline = {};
      for (const s of rawStats) {
        finalStats[s.playerId] = {
          name: s.name, number: s.number,
          goals: s.goals, assists: s.assists,
          present: s.present, late: s.late,
          absent: s.absent, mvpCount: s.mvpCount,
        };
        newBaseline[s.playerId] = {
          present: s.present, late: s.late, absent: s.absent,
          goals: s.goals, assists: s.assists, mvpCount: s.mvpCount,
        };
      }
      await startNewSeason(id, { label, finalStats, matchesSnapshot: matches, newBaseline });
      showToast(`"${label}"이 기록됐어요. 새 시즌을 시작합니다.`);
    } catch (err) {
      console.error(err);
      showToast('시즌 전환에 실패했습니다.');
    }
  };

  const handleRenameSeason = async (newLabel) => {
    setRenamingSeasonId(null);
    try {
      await renamePastSeason(id, renamingSeasonId, newLabel);
    } catch (err) {
      console.error(err);
      showToast('이름 변경에 실패했습니다.');
    }
  };

  const handleTabChange = (key) => {
    setTab(key);
    setSearchParams(key === 'players' ? {} : { tab: key }, { replace: true });
  };

  const handleJoin = async () => {
    try {
      await joinLockerRoom(id, uid);
      showToast('라커룸에 합류했어요! 이제 내 목록에서도 관리할 수 있어요.');
    } catch (err) {
      console.error(err);
      showToast('합류 중 오류가 발생했습니다.');
    }
  };

  // 기록만 보이는 열람 전용 링크 — 팀원 누구에게나 공유
  const handleShare = async () => {
    try {
      const path = `/locker-room/${id}?tab=stats`;
      if (window.location.hostname.includes('tossmini.com')) {
        const tossLink = await Share.createLink({ path: `intoss://lineupmaker${path}`, ogImageUrl: 'https://lineup-maker-tau.vercel.app/og-image.png' });
        await Share.sendMessage({ message: `${name || '팀'} 기록\n${tossLink}` });
      } else {
        await navigator.clipboard.writeText(`${window.location.origin}${path}`);
        showToast('기록 링크가 복사됐어요!');
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error(err);
      showToast('공유 중 오류가 발생했습니다.');
    }
  };

  // 탭 없는 전체 링크 — 열면 "합류하기" 배너가 떠서 관리자로 합류 가능
  const handleInvite = async () => {
    try {
      const path = `/locker-room/${id}`;
      if (window.location.hostname.includes('tossmini.com')) {
        const tossLink = await Share.createLink({ path: `intoss://lineupmaker${path}`, ogImageUrl: 'https://lineup-maker-tau.vercel.app/og-image.png' });
        await Share.sendMessage({ message: `${name || '팀'} 라커룸 관리자로 초대해요\n${tossLink}` });
      } else {
        await navigator.clipboard.writeText(`${window.location.origin}${path}`);
        showToast('관리자 초대 링크가 복사됐어요!');
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error(err);
      showToast('공유 중 오류가 발생했습니다.');
    }
  };

  const canEdit = !!uid && (uid === ownerId || memberIds.includes(uid));

  const handlePlayerPhotoUpdate = (playerId, photoUrl) => {
    const updated = players.map(p => p.id === playerId ? { ...p, photoUrl } : p);
    updateLockerRoom(id, { players: updated }).catch(console.error);
  };

  const handleAddPlayer = () => {
    if (!newName.trim()) return;
    setPlayers(prev => [
      ...prev,
      { id: nextId(), name: newName.trim(), number: newNumber.trim() || '-', position: '' },
    ]);
    setNewName('');
    setNewNumber('');
  };

  const handleDeletePlayer = (pid) => {
    setPlayers(prev => prev.filter(p => p.id !== pid));
  };

  const handleEditStart = (p) => {
    setEditingId(p.id);
    setEditName(p.name);
    setEditNumber(p.number === '-' ? '' : p.number);
    setEditPosition(p.position || '');
  };

  const handleEditDone = () => {
    if (!editName.trim()) return;
    setPlayers(prev => prev.map(p =>
      p.id === editingId
        ? { ...p, name: editName.trim(), number: editNumber.trim() || '-', position: editPosition }
        : p
    ));
    setEditingId(null);
  };

  if (!loaded) {
    return (
      <div style={{ background: C.bg, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 14, color: C.muted }}>불러오는 중...</div>
      </div>
    );
  }

  return (
    <div style={{ background: C.bg, minHeight: '100vh', color: C.text }}>
      <div style={{ maxWidth: 480, margin: '0 auto', padding: '24px 24px 60px' }}>

        {/* 헤더 */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 32 }}>
          <button
            onClick={() => navigate('/my')}
            style={{ background: 'none', border: 'none', color: C.text, cursor: 'pointer', padding: '4px 0 0', flexShrink: 0, display: 'flex' }}
          >
            <ArrowLeft size={24} strokeWidth={2.5} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 11, fontWeight: 600, color: C.muted, letterSpacing: '0.12em', textTransform: 'uppercase', margin: '0 0 6px' }}>
              {isSharedRecordView ? '팀 기록' : '라커룸'}
            </p>
            {isSharedRecordView ? (
              <p style={{ fontSize: 24, fontWeight: 800, color: C.text, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {name || '이름 없는 팀'}
              </p>
            ) : (
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                onBlur={handleNameBlur}
                onKeyDown={e => e.key === 'Enter' && e.target.blur()}
                placeholder="라커룸 이름"
                style={{
                  background: 'transparent', border: 'none',
                  borderBottom: `2px solid ${C.accent}`,
                  outline: 'none', fontSize: 24, fontWeight: 800,
                  color: C.text, width: '100%', paddingBottom: 2,
                }}
              />
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, marginTop: 22, flexShrink: 0 }}>
            <button
              onClick={handleShare}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                background: C.accent, color: C.accentInk,
                border: 'none', borderRadius: 999,
                padding: '10px 16px', fontSize: 13, fontWeight: 700,
                cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap',
              }}
            >
              <Share2 size={14} />
              공유
            </button>
            {!isSharedRecordView && (
              <button
                onClick={handleInvite}
                style={{
                  fontSize: 11, fontWeight: 500, color: C.sub,
                  background: 'none', border: `1px solid ${C.border}`,
                  borderRadius: 999, padding: '5px 12px',
                  cursor: 'pointer', whiteSpace: 'nowrap',
                  transition: 'border-color 0.15s, color 0.15s',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = C.borderMid; e.currentTarget.style.color = C.text; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.sub; }}
              >
                관리자 초대 링크
              </button>
            )}
          </div>
        </div>

        {/* 합류 안내 — 다른 사람이 만든 라커룸에 관리자로 들어온 경우에만 노출 */}
        {!isSharedRecordView && uid && ownerId && uid !== ownerId && !memberIds.includes(uid) && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
            background: C.raised, border: `1px solid ${C.borderMid}`,
            borderRadius: 12, padding: '14px 16px', marginBottom: 24,
          }}>
            <p style={{ fontSize: 13, color: C.sub, margin: 0, lineHeight: 1.5 }}>
              이 라커룸에 아직 합류하지 않았어요.<br />합류하면 내 목록에도 추가되고 함께 관리할 수 있어요.
            </p>
            <button
              onClick={handleJoin}
              style={{
                flexShrink: 0, background: C.blue, color: '#fff',
                border: 'none', borderRadius: 999, padding: '9px 16px',
                fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
              }}
            >
              합류하기
            </button>
          </div>
        )}

        {/* 탭 — 공유 링크로 들어온 경우 기록만 보여주고 숨김 */}
        {!isSharedRecordView && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 24, borderBottom: `1px solid ${C.border}`, paddingBottom: 12 }}>
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => handleTabChange(t.key)}
                style={{
                  padding: '6px 14px', borderRadius: 99,
                  fontSize: 13, fontWeight: active ? 600 : 500,
                  background: active ? C.accent : 'transparent',
                  color: active ? C.accentInk : C.sub,
                  border: `1.5px solid ${active ? C.accent : C.border}`,
                  cursor: 'pointer', transition: 'all 0.15s',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        )}

        {!isSharedRecordView && tab === 'players' && (
        <>
        {/* 선수단 레이블 */}
        <p style={{ fontSize: 11, fontWeight: 600, color: C.muted, letterSpacing: '0.1em', textTransform: 'uppercase', margin: '0 0 12px' }}>
          선수단{' '}
          {players.length > 0 && <span style={{ color: C.blueBright }}>{players.length}명</span>}
        </p>

        {/* 선수 목록 — 번호 오름차순 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
          {players.length === 0 && (
            <p style={{ fontSize: 13, color: C.muted, margin: 0 }}>아직 선수가 없어요. 아래에서 추가하세요.</p>
          )}
          {sortPlayersByNumber(players).map(p =>
            editingId === p.id ? (
              <div
                key={p.id}
                style={{
                  background: C.surface, border: `1px solid ${C.accent}`,
                  borderRadius: 12, padding: '10px 12px',
                  display: 'flex', flexDirection: 'column', gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    value={editNumber}
                    onChange={e => setEditNumber(e.target.value)}
                    placeholder="#"
                    style={{
                      width: 36, background: 'transparent', border: 'none', outline: 'none',
                      fontSize: 13, fontWeight: 700, color: C.blueBright, textAlign: 'center',
                    }}
                  />
                  <div style={{ width: 1, height: 18, background: C.borderMid, flexShrink: 0 }} />
                  <input
                    autoFocus
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleEditDone()}
                    style={{
                      flex: 1, background: 'transparent', border: 'none', outline: 'none',
                      fontSize: 14, color: C.text,
                    }}
                  />
                  <button onClick={handleEditDone} style={{ background: 'none', border: 'none', color: C.blueBright, cursor: 'pointer', display: 'flex', padding: 4 }}>
                    <Check size={16} />
                  </button>
                  <button onClick={() => setEditingId(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', display: 'flex', padding: 4 }}>
                    <X size={16} />
                  </button>
                </div>
                {/* 포지션 선택 — 관리자만 */}
                {canEdit && (
                  <div style={{ display: 'flex', gap: 5, paddingLeft: 2 }}>
                    {POSITIONS.map(pos => (
                      <button
                        key={pos}
                        onClick={() => setEditPosition(editPosition === pos ? '' : pos)}
                        style={{
                          padding: '3px 11px', borderRadius: 99, fontSize: 11, fontWeight: 700,
                          background: editPosition === pos ? POSITION_COLORS[pos] : 'transparent',
                          color: editPosition === pos ? '#fff' : C.muted,
                          border: `1px solid ${editPosition === pos ? POSITION_COLORS[pos] : C.border}`,
                          cursor: 'pointer', transition: 'all 0.12s',
                        }}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div
                key={p.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  background: C.surface, border: `1px solid ${C.border}`,
                  borderRadius: 12, padding: '12px 16px',
                  transition: 'border-color 0.15s',
                }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = C.borderMid)}
                onMouseLeave={e => (e.currentTarget.style.borderColor = C.border)}
              >
                <button
                  onClick={() => setProfilePlayerId(p.id)}
                  style={{
                    width: 36, height: 36, borderRadius: 10, flexShrink: 0,
                    background: p.photoUrl ? 'transparent' : `linear-gradient(135deg, ${C.blue} 0%, ${C.blueLight} 100%)`,
                    border: 'none', cursor: 'pointer', padding: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13, fontWeight: 800, color: '#fff',
                    overflow: 'hidden', position: 'relative',
                  }}
                >
                  {p.photoUrl ? (
                    <img src={p.photoUrl} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    p.number && p.number !== '-' ? p.number : '?'
                  )}
                </button>
                {p.photoUrl && p.number && p.number !== '-' && (
                  <span style={{
                    fontSize: 13, fontWeight: 700, color: C.sub,
                    flexShrink: 0, minWidth: 18, textAlign: 'center',
                  }}>
                    {p.number}
                  </span>
                )}
                <span
                  onClick={() => setProfilePlayerId(p.id)}
                  style={{ flex: 1, fontSize: 15, fontWeight: 600, color: C.text, cursor: 'pointer' }}
                >
                  {p.name}
                </span>
                {p.position && (
                  <span style={{
                    fontSize: 10, fontWeight: 700,
                    padding: '2px 8px', borderRadius: 99,
                    background: POSITION_COLORS[p.position],
                    color: '#fff', flexShrink: 0,
                  }}>
                    {p.position}
                  </span>
                )}
                {canEdit && (
                  <button
                    onClick={() => handleEditStart(p)}
                    style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', display: 'flex', padding: 4 }}
                    title="선수 정보 수정"
                  >
                    <Pencil size={13} />
                  </button>
                )}
                {canEdit && (
                  <button
                    onClick={() => handleDeletePlayer(p.id)}
                    style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', display: 'flex', padding: 4 }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )
          )}
        </div>

        {/* 선수 추가 폼 */}
        <div style={{
          display: 'flex', alignItems: 'center',
          borderRadius: 12, background: C.surface, border: `1px solid ${C.border}`,
          overflow: 'hidden', paddingLeft: 12,
        }}>
          <input
            value={newNumber}
            onChange={e => setNewNumber(e.target.value)}
            placeholder="#"
            style={{
              width: 36, background: 'transparent', border: 'none', outline: 'none',
              fontSize: 13, fontWeight: 700, color: C.blueBright, textAlign: 'center',
            }}
          />
          <div style={{ width: 1, height: 20, background: C.border, flexShrink: 0 }} />
          <input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleAddPlayer()}
            placeholder="선수 이름 입력"
            style={{
              flex: 1, background: 'transparent', border: 'none', outline: 'none',
              padding: '13px 10px', fontSize: 14, color: C.text,
            }}
          />
          <button
            onClick={handleAddPlayer}
            style={{
              width: 46, height: 46, background: C.blue, border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', flexShrink: 0,
            }}
          >
            <Plus size={18} color="#fff" />
          </button>
        </div>

        <p style={{ fontSize: 12, color: C.muted, textAlign: 'center', marginTop: 16 }}>
          선수를 탭하면 수정할 수 있어요 · 자동 저장됩니다
        </p>
        </>
        )}

        {!isSharedRecordView && tab === 'lineups' && (
          <LineupsTab lineups={teamLineups} loading={lineupsState === 'loading'} navigate={navigate} />
        )}

        {(isSharedRecordView || tab === 'stats') && (
          <StatsTab
            teamId={id}
            players={players}
            lineups={teamLineups}
            archivedRecord={archivedRecord}
            statsBaseline={statsBaseline}
            loading={lineupsState === 'loading'}
            canEdit={!!uid && (uid === ownerId || memberIds.includes(uid))}
            matches={matches}
            pastSeasons={pastSeasons}
            onAddMatch={handleAddMatch}
            onDeleteMatch={handleDeleteMatch}
            onUpdateMatch={handleUpdateMatch}
            onStartNewSeason={() => setShowNewSeasonModal(true)}
            onRenameSeason={(seasonId) => setRenamingSeasonId(seasonId)}
            onPlayerClick={(pid) => setProfilePlayerId(pid)}
            seasonKey={seasonKey}
            onSeasonChange={setSeasonKey}
          />
        )}
      </div>
      <Toast message={toast} />

      {showNewSeasonModal && (
        <NewSeasonModal
          currentYear={new Date().getFullYear()}
          onSave={handleStartNewSeason}
          onClose={() => setShowNewSeasonModal(false)}
        />
      )}

      {renamingSeasonId && (
        <RenameSeasonModal
          initialLabel={pastSeasons.find(s => s.id === renamingSeasonId)?.label ?? ''}
          onSave={handleRenameSeason}
          onClose={() => setRenamingSeasonId(null)}
        />
      )}

      {profilePlayerId && (() => {
        const profilePlayer = players.find(p => p.id === profilePlayerId);
        const activePastSeason = seasonKey !== 'current'
          ? ((pastSeasons || []).find((s) => String(s.id) === String(seasonKey)) ?? null)
          : null;
        const seasonLabel = activePastSeason ? activePastSeason.label : '현재 시즌';
        let profileStats;
        if (activePastSeason) {
          const snap = activePastSeason.finalStats?.[profilePlayerId];
          profileStats = snap ? { ...snap, playerId: profilePlayerId } : null;
        } else {
          profileStats = lineupsState === 'loaded'
            ? aggregateTeamRecords(players, teamLineups, archivedRecord, statsBaseline).find(s => s.playerId === profilePlayerId)
            : null;
        }
        return (
          <PlayerProfileModal
            player={profilePlayer}
            stats={profileStats}
            statsLoading={!activePastSeason && lineupsState !== 'loaded'}
            seasonLabel={seasonLabel}
            teamId={id}
            canEdit={canEdit}
            onPhotoUpdate={handlePlayerPhotoUpdate}
            showToast={showToast}
            onClose={() => setProfilePlayerId(null)}
          />
        );
      })()}
    </div>
  );
}

function LineupsTab({ lineups, loading, navigate }) {
  if (loading) {
    return <p style={{ fontSize: 13, color: C.muted }}>불러오는 중...</p>;
  }
  if (lineups.length === 0) {
    return <p style={{ fontSize: 13, color: C.muted }}>이 팀에 연결된 라인업이 없어요. 라인업 편집 화면에서 "팀 연결"로 이어줄 수 있어요.</p>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {lineups.map((lu) => (
        <div
          key={lu.id}
          role="button"
          tabIndex={0}
          onClick={() => navigate(`/view/${lu.id}`)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/view/${lu.id}`); } }}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            background: C.surface, border: `1px solid ${C.border}`,
            borderRadius: 12, padding: '12px 12px 12px 20px',
            color: C.text, fontSize: 15, fontWeight: 600,
            cursor: 'pointer', transition: 'border-color 0.15s, background 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = C.borderMid; e.currentTarget.style.background = C.raised; }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.background = C.surface; }}
        >
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: lu.teamName ? C.text : C.muted }}>
            {lu.teamName || '이름 없는 라인업'}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 500, color: C.sub, flexShrink: 0, marginLeft: 12 }}>
            보기 <ArrowRight size={14} />
          </span>
        </div>
      ))}
    </div>
  );
}

function SeasonDropdown({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const selected = options.find((o) => o.key === value) ?? options[0];

  return (
    <div ref={ref} style={{ position: 'relative', flex: 1 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: C.raised, border: `1px solid ${open ? C.borderMid : C.border}`,
          borderRadius: 10, padding: '9px 12px',
          fontSize: 13, fontWeight: 600, color: C.text, cursor: 'pointer',
          transition: 'border-color 0.15s',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          {selected?.label}
          <span style={{
            fontSize: 10, fontWeight: 700,
            background: C.accent, color: C.accentInk,
            borderRadius: 99, padding: '1px 6px',
          }}>
            {selected?.matchCount}
          </span>
        </span>
        <ChevronDown size={14} style={{ color: C.muted, flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0,
          background: C.surface, border: `1px solid ${C.borderMid}`,
          borderRadius: 10, overflow: 'hidden', zIndex: 50,
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
        }}>
          {options.map((o) => {
            const active = o.key === value;
            return (
              <button
                key={o.key}
                type="button"
                onClick={() => { onChange(o.key); setOpen(false); }}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  background: active ? C.raised : 'transparent',
                  border: 'none', padding: '11px 14px',
                  fontSize: 13, fontWeight: active ? 700 : 500,
                  color: active ? C.text : C.sub, cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {o.label}
                <span style={{
                  fontSize: 10, fontWeight: 700,
                  background: active ? C.accent : C.border,
                  color: active ? C.accentInk : C.muted,
                  borderRadius: 99, padding: '1px 6px',
                }}>
                  {o.matchCount}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const STATS_SORT_TABS = [
  { key: 'goals', label: '골' },
  { key: 'assists', label: '도움' },
  { key: 'attendance', label: '출석' },
  { key: 'mvp', label: 'MVP' },
];

function sortStats(stats, sortBy) {
  const sorted = [...stats];
  if (sortBy === 'assists') sorted.sort((a, b) => b.assists - a.assists);
  else if (sortBy === 'attendance') sorted.sort((a, b) => b.present - a.present);
  else if (sortBy === 'mvp') sorted.sort((a, b) => b.mvpCount - a.mvpCount);
  else sorted.sort((a, b) => b.goals - a.goals);
  return sorted;
}

function StatsTab({ teamId, players, lineups, archivedRecord, statsBaseline, loading, canEdit, matches, onAddMatch, onDeleteMatch, onUpdateMatch, onStartNewSeason, onRenameSeason, pastSeasons, onPlayerClick, seasonKey, onSeasonChange }) {
  const [view, setView] = useState('players');
  const [sortBy, setSortBy] = useState('goals');
  const [expandedPlayerId, setExpandedPlayerId] = useState(null);
  const [displayOrder, setDisplayOrder] = useState(null); // 편집 중 sort 고정

  const activePastSeason = seasonKey !== 'current'
    ? ((pastSeasons || []).find((s) => String(s.id) === String(seasonKey)) ?? null)
    : null;

  const ready = !loading && players.length > 0;
  const liveStats = ready
    ? sortStats(aggregateTeamRecords(players, lineups, archivedRecord, statsBaseline), sortBy)
    : [];
  const currentStats = displayOrder || liveStats;

  // 과거 시즌: finalStats 스냅샷에서 직접 파생
  const pastStats = activePastSeason
    ? sortStats(
        Object.entries(activePastSeason.finalStats || {}).map(([playerId, s]) => ({ playerId, ...s })),
        sortBy
      )
    : null;

  const activeStats = activePastSeason ? pastStats : currentStats;
  const activeMatches = activePastSeason ? (activePastSeason.matches ?? []) : (matches ?? []);

  // 경기 요약 계산 — activeMatches 기준
  const totalMatches = activeMatches.length;
  const matchWins = activeMatches.filter(m => Number(m.myScore) > Number(m.opponentScore)).length;
  const matchDraws = activeMatches.filter(m => Number(m.myScore) === Number(m.opponentScore)).length;
  const matchLosses = totalMatches - matchWins - matchDraws;
  const matchWinRate = totalMatches > 0 ? Math.round((matchWins / totalMatches) * 100) : 0;

  const seasonTabs = [
    { key: 'current', label: '현재 시즌', matchCount: (matches ?? []).length },
    ...(pastSeasons || []).slice().reverse().map((s) => ({ key: s.id, label: s.label, matchCount: (s.matches || []).length })),
  ];

  const handleExpand = (playerId) => {
    if (expandedPlayerId === playerId) {
      setExpandedPlayerId(null);
      setDisplayOrder(null);
    } else {
      setDisplayOrder([...liveStats]);
      setExpandedPlayerId(playerId);
    }
  };

  const handleEditDone = () => {
    setExpandedPlayerId(null);
    setDisplayOrder(null);
  };

  const highlight = (s) => {
    if (sortBy === 'assists') return `${s.assists}도움`;
    if (sortBy === 'attendance') return `${s.present}출석`;
    if (sortBy === 'mvp') return `MVP ${s.mvpCount}`;
    return `${s.goals}골`;
  };

  return (
    <div>
      {/* 시즌 선택 드롭다운 — 과거 시즌이 하나라도 있을 때만 표시 */}
      {seasonTabs.length > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <SeasonDropdown
            value={seasonKey}
            options={seasonTabs}
            onChange={(key) => {
              onSeasonChange(key);
              setView('players');
              setExpandedPlayerId(null);
              setDisplayOrder(null);
            }}
          />
          {canEdit && seasonKey !== 'current' && (
            <button
              type="button"
              onClick={() => onRenameSeason?.(seasonKey)}
              style={{
                display: 'flex', alignItems: 'center',
                background: 'transparent', border: `1px solid ${C.border}`,
                borderRadius: 8, padding: '8px 10px',
                color: C.muted, cursor: 'pointer', flexShrink: 0,
              }}
            >
              <Pencil size={13} />
            </button>
          )}
        </div>
      )}

      {/* 경기 요약 — 총/승/무/패/승률 */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 1,
        background: C.border, borderRadius: 12, overflow: 'hidden', marginBottom: 16,
      }}>
        {[
          { label: '경기', value: totalMatches, color: C.text },
          { label: '승', value: matchWins, color: '#2ecc71' },
          { label: '무', value: matchDraws, color: C.sub },
          { label: '패', value: matchLosses, color: '#e74c3c' },
          { label: '승률', value: `${matchWinRate}%`, color: C.blueBright },
        ].map(item => (
          <div key={item.label} style={{ background: C.surface, padding: '12px 4px', textAlign: 'center' }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: item.color, marginBottom: 2 }}>{item.value}</div>
            <div style={{ fontSize: 10, fontWeight: 600, color: C.muted, letterSpacing: '0.08em' }}>{item.label}</div>
          </div>
        ))}
      </div>

      {/* 서브탭 */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, borderBottom: `1px solid ${C.border}`, paddingBottom: 12 }}>
        {[{ key: 'players', label: '선수 기록' }, { key: 'matches', label: '시즌 전적' }].map((t) => {
          const active = view === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setView(t.key)}
              style={{
                padding: '6px 14px', borderRadius: 99,
                fontSize: 13, fontWeight: active ? 600 : 500,
                background: active ? C.accent : 'transparent',
                color: active ? C.accentInk : C.sub,
                border: `1.5px solid ${active ? C.accent : C.border}`,
                cursor: 'pointer', transition: 'all 0.15s',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {view === 'matches' && (
        <MatchHistory
          players={players}
          matches={activeMatches}
          canEdit={canEdit && !activePastSeason}
          onAddMatch={onAddMatch}
          onDeleteMatch={onDeleteMatch}
          onUpdateMatch={onUpdateMatch}
        />
      )}

      {view === 'players' && (loading ? (
        <p style={{ fontSize: 13, color: C.muted }}>불러오는 중...</p>
      ) : players.length === 0 ? (
        <p style={{ fontSize: 13, color: C.muted }}>선수단을 먼저 등록해주세요.</p>
      ) : (
      <>
      {canEdit && !activePastSeason && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <button
            type="button"
            onClick={onStartNewSeason}
            style={{
              fontSize: 11, fontWeight: 600, color: C.blueBright,
              background: 'transparent', border: `1px solid ${C.blueBright}40`,
              borderRadius: 99, padding: '5px 12px', cursor: 'pointer',
            }}
          >
            새 시즌 시작
          </button>
        </div>
      )}
      {/* 정렬 기준 탭 */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
        {STATS_SORT_TABS.map((t) => {
          const active = sortBy === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setSortBy(t.key)}
              style={{
                padding: '5px 14px', borderRadius: 99,
                fontSize: 12, fontWeight: active ? 600 : 500,
                background: active ? C.accent : 'transparent',
                color: active ? C.accentInk : C.sub,
                border: `1.5px solid ${active ? C.accent : C.border}`,
                cursor: 'pointer', transition: 'all 0.15s',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(activeStats || []).map((s, i) => {
          const expanded = !activePastSeason && expandedPlayerId === s.playerId;
          return (
            <div
              key={s.playerId}
              style={{
                display: 'flex', flexDirection: 'column', gap: 8,
                background: C.surface, border: `1px solid ${C.border}`,
                borderRadius: 12, padding: '12px 16px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ width: 18, flexShrink: 0, fontSize: 12, fontWeight: 700, color: C.muted, textAlign: 'right' }}>
                  {i + 1}
                </span>
                <span style={{
                  width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                  background: C.raised, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 12, fontWeight: 700, color: C.blueLight,
                }}>
                  {s.number || '-'}
                </span>
                <span
                  onClick={() => onPlayerClick?.(s.playerId)}
                  style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer' }}
                >
                  {s.name}
                </span>
                {(() => { const pos = players.find(p => p.id === s.playerId)?.position; return pos ? (
                  <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: POSITION_COLORS[pos], color: '#fff', flexShrink: 0 }}>{pos}</span>
                ) : null; })()}
                <span style={{ fontSize: 13, fontWeight: 700, color: C.blueBright, flexShrink: 0, minWidth: 44, textAlign: 'right' }}>
                  {highlight(s)}
                </span>
                {canEdit && !activePastSeason && (
                  <button
                    type="button"
                    onClick={() => handleExpand(s.playerId)}
                    aria-label="기록 직접 수정"
                    title="기록 직접 수정"
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: 24, height: 24, borderRadius: 6, flexShrink: 0,
                      background: expanded ? C.raised : 'transparent',
                      border: `1px solid ${expanded ? C.borderMid : 'transparent'}`,
                      color: C.sub, cursor: 'pointer',
                    }}
                  >
                    {expanded ? <ChevronDown size={14} /> : <Pencil size={13} />}
                  </button>
                )}
              </div>
              <div style={{ paddingLeft: 74, fontSize: 11, color: C.sub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                골 {s.goals} · 도움 {s.assists} · 출석 {s.present} · 지각 {s.late} · 불참 {s.absent} · MVP {s.mvpCount}
              </div>
              {expanded && (
                <StatAdjustPanel stat={s} teamId={teamId} archivedRecord={archivedRecord} onDone={handleEditDone} />
              )}
            </div>
          );
        })}
      </div>
      </>
      ))}
    </div>
  );
}

const ADJUST_FIELDS = [
  { key: 'goals', label: '골', color: undefined },
  { key: 'assists', label: '도움', color: undefined },
  { key: 'present', label: '출석', color: '#2ecc71' },
  { key: 'late', label: '지각', color: '#f0ad4e' },
  { key: 'absent', label: '불참', color: '#c43f3f' },
  { key: 'mvpCount', label: 'MVP', color: '#f0ad4e' },
];

function StatAdjustPanel({ stat, teamId, archivedRecord, onDone }) {
  const [localValues, setLocalValues] = useState(() => ({
    goals: stat.goals || 0,
    assists: stat.assists || 0,
    present: stat.present || 0,
    late: stat.late || 0,
    absent: stat.absent || 0,
    mvpCount: stat.mvpCount || 0,
  }));

  const handleChange = (field, delta) => {
    setLocalValues((prev) => ({ ...prev, [field]: Math.max(0, prev[field] + delta) }));
  };

  const handleDone = () => {
    const fields = ['goals', 'assists', 'present', 'late', 'absent', 'mvpCount'];
    let newArchived = archivedRecord;
    for (const field of fields) {
      const delta = localValues[field] - (stat[field] || 0);
      if (delta !== 0) {
        newArchived = adjustArchivedStat(newArchived, stat.playerId, field, delta, stat[field] || 0);
      }
    }
    updateLockerRoom(teamId, { archivedRecord: newArchived }).catch(console.error);
    onDone();
  };

  return (
    <div style={{ paddingLeft: 74 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 12 }}>
        {ADJUST_FIELDS.map((f) => (
          <Stepper
            key={f.key}
            label={f.label}
            count={localValues[f.key]}
            onChange={(d) => handleChange(f.key, d)}
            color={f.color}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={handleDone}
        style={{
          fontSize: 12, fontWeight: 700,
          background: C.accent, color: C.accentInk,
          border: 'none', borderRadius: 99,
          padding: '7px 20px', cursor: 'pointer',
        }}
      >
        수정 완료
      </button>
    </div>
  );
}

function monthLabel(monthKey) {
  const [y, m] = monthKey.split('-');
  return m ? `${y}년 ${Number(m)}월` : '날짜 없음';
}

// 날짜(YYYY-MM-DD) 기준 월별로 묶고, 최신 월 · 최신 경기가 먼저 오도록 정렬
function groupMatchesByMonth(matches) {
  const groups = new Map();
  for (const m of matches) {
    const key = (m.date || '').slice(0, 7) || '날짜 없음';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  return Array.from(groups.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, items]) => [
      month,
      items.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)),
    ]);
}

function MatchHistory({ players, matches, canEdit, onAddMatch, onDeleteMatch, onUpdateMatch }) {
  const grouped = groupMatchesByMonth(matches);
  // 마운트 시 가장 최근 월 자동 오픈
  const [openMonth, setOpenMonth] = useState(() => grouped[0]?.[0] ?? null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingMatch, setEditingMatch] = useState(null);
  const playerName = (pid) => players.find((p) => p.id === pid)?.name || '알 수 없음';

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <p style={{ fontSize: 11, fontWeight: 600, color: C.muted, letterSpacing: '0.1em', textTransform: 'uppercase', margin: 0 }}>
          시즌 전적
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: 4,
              background: 'transparent', border: `1px solid ${C.border}`,
              borderRadius: 99, padding: '5px 12px',
              fontSize: 12, fontWeight: 600, color: C.sub, cursor: 'pointer',
            }}
          >
            <Plus size={12} /> 경기 추가
          </button>
        )}
      </div>

      {grouped.length === 0 ? (
        <p style={{ fontSize: 13, color: C.muted, marginBottom: 0 }}>아직 기록된 경기가 없어요.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {grouped.map(([month, items]) => {
            const open = openMonth === month;
            return (
              <div key={month} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => setOpenMonth(open ? null : month)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    background: 'transparent', border: 'none', padding: '12px 16px',
                    fontSize: 14, fontWeight: 700, color: C.text, cursor: 'pointer',
                  }}
                >
                  <span>{monthLabel(month)}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: C.sub }}>
                    {items.length}경기
                    <ChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                  </span>
                </button>
                {open && (
                  <div style={{ borderTop: `1px solid ${C.border}`, padding: '4px 12px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {items.map((m) => (
                      <MatchRow key={m.id} match={m} playerName={playerName} canEdit={canEdit} onEdit={() => setEditingMatch(m)} onDelete={() => onDeleteMatch(m.id)} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showAddModal && (
        <AddMatchModal
          players={players}
          onSave={(match) => { onAddMatch(match); setShowAddModal(false); }}
          onClose={() => setShowAddModal(false)}
        />
      )}
      {editingMatch && (
        <AddMatchModal
          players={players}
          initialMatch={editingMatch}
          onSave={(match) => { onUpdateMatch(match); setEditingMatch(null); }}
          onClose={() => setEditingMatch(null)}
        />
      )}
    </div>
  );
}

function MatchRow({ match, playerName, canEdit, onEdit, onDelete }) {
  const [expanded, setExpanded] = useState(false);
  const goalEntries = Object.entries(match.goals || {}).filter(([, c]) => c > 0);
  const assistEntries = Object.entries(match.assists || {}).filter(([, c]) => c > 0);
  const hasScorers = goalEntries.length > 0 || assistEntries.length > 0;

  const myScore = Number(match.myScore);
  const oppScore = Number(match.opponentScore);
  const resultColor = myScore > oppScore ? '#2ecc71' : myScore < oppScore ? '#e74c3c' : C.sub;
  const resultLabel = myScore > oppScore ? '승' : myScore < oppScore ? '패' : '무';

  return (
    <div style={{ background: C.raised, borderRadius: 10, overflow: 'hidden' }}>
      <div
        onClick={() => hasScorers && setExpanded((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', cursor: hasScorers ? 'pointer' : 'default' }}
      >
        <span style={{
          fontSize: 11, fontWeight: 700, color: resultColor,
          background: `${resultColor}18`, border: `1px solid ${resultColor}40`,
          borderRadius: 6, padding: '2px 6px', flexShrink: 0,
        }}>
          {resultLabel}
        </span>
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          vs {match.opponentName || '상대팀'}
        </span>
        <span style={{ fontSize: 11, color: C.muted, flexShrink: 0 }}>{match.date || '-'}</span>
        <span style={{ fontSize: 14, fontWeight: 800, color: C.blueBright, flexShrink: 0 }}>
          {match.myScore} : {match.opponentScore}
        </span>
        {hasScorers && (
          <ChevronDown
            size={14}
            style={{
              flexShrink: 0, color: C.muted,
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.15s',
            }}
          />
        )}
        {canEdit && (
          <>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onEdit(); }}
              aria-label="경기 기록 수정"
              style={{ display: 'flex', background: 'none', border: 'none', color: C.muted, cursor: 'pointer', padding: 2, flexShrink: 0 }}
            >
              <Pencil size={13} />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              aria-label="경기 기록 삭제"
              style={{ display: 'flex', background: 'none', border: 'none', color: C.muted, cursor: 'pointer', padding: 2, flexShrink: 0 }}
            >
              <X size={13} />
            </button>
          </>
        )}
      </div>
      {hasScorers && !expanded && (
        <div style={{
          padding: '0 12px 8px',
          fontSize: 11, color: C.muted,
          display: 'flex', alignItems: 'center', gap: 4,
        }}>
          <ChevronDown size={11} style={{ opacity: 0.5 }} />
          <span>탭하면 득점 기록을 볼 수 있어요</span>
        </div>
      )}
      {expanded && hasScorers && (
        <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {goalEntries.map(([pid, c]) => (
            <span key={`g-${pid}`} style={{
              fontSize: 11, fontWeight: 700,
              padding: '3px 9px', borderRadius: 99,
              background: `${C.blueBright}18`, color: C.blueBright,
              border: `1px solid ${C.blueBright}40`,
            }}>
              ⚽ {playerName(pid)}{c > 1 ? ` ×${c}` : ''}
            </span>
          ))}
          {assistEntries.map(([pid, c]) => (
            <span key={`a-${pid}`} style={{
              fontSize: 11, fontWeight: 700,
              padding: '3px 9px', borderRadius: 99,
              background: `${C.blueLight}12`, color: C.blueLight,
              border: `1px solid ${C.blueLight}35`,
            }}>
              🅰️ {playerName(pid)}{c > 1 ? ` ×${c}` : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function AddMatchModal({ players, onSave, onClose, initialMatch }) {
  const isEdit = !!initialMatch;
  const [date, setDate] = useState(() => initialMatch?.date ?? new Date().toISOString().slice(0, 10));
  const [opponentName, setOpponentName] = useState(initialMatch?.opponentName ?? '');
  const [myScore, setMyScore] = useState(String(initialMatch?.myScore ?? '0'));
  const [opponentScore, setOpponentScore] = useState(String(initialMatch?.opponentScore ?? '0'));
  const [goals, setGoals] = useState(initialMatch?.goals ?? {});
  const [assists, setAssists] = useState(initialMatch?.assists ?? {});

  const handleGoalChange = (pid, delta) => {
    setGoals((prev) => ({ ...prev, [pid]: Math.max(0, (prev[pid] || 0) + delta) }));
  };
  const handleAssistChange = (pid, delta) => {
    setAssists((prev) => ({ ...prev, [pid]: Math.max(0, (prev[pid] || 0) + delta) }));
  };

  const handleSubmit = () => {
    if (!opponentName.trim()) return;
    onSave({
      id: isEdit ? initialMatch.id : nextId(),
      date,
      opponentName: opponentName.trim(),
      myScore: Math.max(0, Number(myScore) || 0),
      opponentScore: Math.max(0, Number(opponentScore) || 0),
      goals,
      assists,
      createdAt: isEdit ? initialMatch.createdAt : Date.now(),
    });
  };

  const inputStyle = {
    background: C.raised, border: `1px solid ${C.border}`, borderRadius: 10,
    padding: '10px 12px', fontSize: 14, color: C.text, outline: 'none',
    width: '100%', boxSizing: 'border-box', WebkitAppearance: 'none',
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 200, padding: '0 24px',
        overscrollBehavior: 'none',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 400, maxHeight: '85vh', overflowY: 'auto',
          background: C.surface, borderRadius: 20, padding: '24px',
          overscrollBehavior: 'contain',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <p style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: '0 0 16px' }}>{isEdit ? '경기 기록 수정' : '경기 기록 추가'}</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
          <input
            value={opponentName}
            onChange={(e) => setOpponentName(e.target.value)}
            placeholder="상대팀 이름"
            style={inputStyle}
          />
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: C.blueBright, letterSpacing: '0.05em' }}>우리팀</span>
              <input
                type="number" min="0" value={myScore}
                onChange={(e) => setMyScore(e.target.value)}
                style={{ ...inputStyle, textAlign: 'center', fontSize: 20, fontWeight: 800, padding: '10px 8px' }}
              />
            </div>
            <span style={{ color: C.muted, fontWeight: 700, fontSize: 20, paddingBottom: 10, flexShrink: 0 }}>:</span>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: C.muted, letterSpacing: '0.05em' }}>상대팀</span>
              <input
                type="number" min="0" value={opponentScore}
                onChange={(e) => setOpponentScore(e.target.value)}
                style={{ ...inputStyle, textAlign: 'center', fontSize: 20, fontWeight: 800, padding: '10px 8px' }}
              />
            </div>
          </div>
        </div>

        <p style={{ fontSize: 12, fontWeight: 600, color: C.muted, margin: '0 0 8px' }}>골 / 도움</p>
        {players.length === 0 ? (
          <p style={{ fontSize: 13, color: C.muted }}>등록된 선수가 없어요.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 20 }}>
            {players.map((p) => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0' }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{p.name}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <Stepper label="골" count={goals[p.id] || 0} onChange={(d) => handleGoalChange(p.id, d)} />
                  <Stepper label="도움" count={assists[p.id] || 0} onChange={(d) => handleAssistChange(p.id, d)} />
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1, background: 'transparent', border: `1px solid ${C.border}`,
              borderRadius: 12, padding: '12px', fontSize: 14, fontWeight: 700,
              color: C.sub, cursor: 'pointer',
            }}
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!opponentName.trim()}
            style={{
              flex: 1, background: C.accent, border: 'none',
              borderRadius: 12, padding: '12px', fontSize: 14, fontWeight: 700,
              color: C.accentInk, cursor: opponentName.trim() ? 'pointer' : 'default',
              opacity: opponentName.trim() ? 1 : 0.5,
            }}
          >
            {isEdit ? '수정' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PlayerProfileModal({ player, stats, statsLoading, seasonLabel, teamId, canEdit, onPhotoUpdate, showToast, onClose }) {
  const [showPhotoMenu, setShowPhotoMenu] = useState(false);
  const [uploading, setUploading] = useState(false);

  if (!player) return null;

  const hasNumber = player.number && player.number !== '-';

  const handlePhotoSource = async (source) => {
    setShowPhotoMenu(false);
    setUploading(true);
    try {
      let imageResult;
      if (source === 'camera') {
        imageResult = await Device.openCamera({ base64: true, maxWidth: 128 });
      } else {
        const photos = await Device.getPhotos({ maxCount: 1, maxWidth: 128, base64: true });
        if (!photos || photos.length === 0) return;
        imageResult = photos[0];
      }
      if (!imageResult?.dataUri) {
        showToast('사진을 가져오지 못했어요.');
        return;
      }
      const photoUrl = `data:image/jpeg;base64,${imageResult.dataUri}`;
      onPhotoUpdate(player.id, photoUrl);
    } catch (err) {
      console.error('사진 저장 실패:', err);
      showToast(`실패: ${err?.code ?? err?.message ?? String(err)}`);
    } finally {
      setUploading(false);
    }
  };

  const statItems = [
    { label: '골', value: stats?.goals ?? '-' },
    { label: '도움', value: stats?.assists ?? '-' },
    { label: '출석', value: stats?.present ?? '-' },
    { label: '지각', value: stats?.late ?? '-' },
    { label: '불참', value: stats?.absent ?? '-' },
    { label: 'MVP', value: stats?.mvpCount ?? '-' },
  ];

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 200, padding: '0 24px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 340, position: 'relative',
          background: C.surface, borderRadius: 24, padding: '28px 24px 24px',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
        }}
      >
        <button
          onClick={onClose}
          style={{
            position: 'absolute', top: 14, right: 14,
            background: C.raised, border: 'none', borderRadius: 8,
            width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: C.muted,
          }}
        >
          <X size={15} />
        </button>

        {/* 프로필 아바타 */}
        <div style={{ position: 'relative' }}>
          <div style={{
            position: 'relative',
            width: 100, height: 100, borderRadius: '50%', flexShrink: 0,
            background: player.photoUrl ? '#000' : `linear-gradient(140deg, ${C.blue} 0%, ${C.blueLight} 100%)`,
            boxShadow: `0 8px 24px ${C.blue}55`,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            overflow: 'hidden',
          }}>
            {player.photoUrl ? (
              <img src={player.photoUrl} alt={player.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : uploading ? (
              <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>업로드 중...</span>
            ) : hasNumber ? (
              <>
                <span style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.6)', letterSpacing: '0.15em', marginBottom: 1 }}>NO.</span>
                <span style={{ fontSize: player.number.length > 2 ? 26 : 34, fontWeight: 900, color: '#fff', lineHeight: 1 }}>
                  {player.number}
                </span>
              </>
            ) : (
              <span style={{ fontSize: 36, fontWeight: 900, color: 'rgba(255,255,255,0.5)' }}>–</span>
            )}
            {/* 사진 위 등번호 오버레이 */}
            {player.photoUrl && hasNumber && !uploading && (
              <div style={{
                position: 'absolute', bottom: 0, left: 0, right: 0, height: 46,
                background: 'linear-gradient(to bottom, transparent, rgba(0,0,0,0.68))',
                display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'flex-end',
                paddingBottom: 9,
              }}>
                <span style={{ fontSize: 7, fontWeight: 700, color: 'rgba(255,255,255,0.6)', letterSpacing: '0.14em', lineHeight: 1, marginBottom: 1 }}>NO.</span>
                <span style={{ fontSize: player.number.length > 2 ? 16 : 20, fontWeight: 900, color: '#fff', lineHeight: 1 }}>
                  {player.number}
                </span>
              </div>
            )}
          </div>
          {/* 카메라 버튼 (관리자만) */}
          {canEdit && !uploading && (
            <button
              onClick={(e) => { e.stopPropagation(); setShowPhotoMenu(true); }}
              style={{
                position: 'absolute', bottom: 0, right: 0,
                width: 30, height: 30, borderRadius: '50%',
                background: C.blue, border: `2px solid ${C.surface}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Camera size={14} color="#fff" />
            </button>
          )}
        </div>

        {/* 이름 · 포지션 */}
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.text, marginBottom: 8 }}>{player.name}</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
            {player.position && (
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '3px 12px', borderRadius: 99,
                background: POSITION_COLORS[player.position], color: '#fff',
              }}>
                {player.position}
              </span>
            )}
            {seasonLabel && (
              <span style={{
                fontSize: 10, fontWeight: 600, padding: '3px 10px', borderRadius: 99,
                background: C.raised, color: C.muted, border: `1px solid ${C.border}`,
              }}>
                {seasonLabel}
              </span>
            )}
          </div>
        </div>

        {/* 기록 그리드 */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1,
          width: '100%', background: C.border, borderRadius: 14, overflow: 'hidden',
        }}>
          {statsLoading ? (
            <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 20, fontSize: 13, color: C.muted }}>
              기록 불러오는 중...
            </div>
          ) : statItems.map((item) => (
            <div key={item.label} style={{ background: C.surface, padding: '14px 8px', textAlign: 'center' }}>
              <div style={{ fontSize: 20, fontWeight: 800, color: C.text, marginBottom: 2 }}>{item.value}</div>
              <div style={{ fontSize: 10, fontWeight: 600, color: C.muted, letterSpacing: '0.08em' }}>{item.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 사진 선택 액션 시트 */}
      {showPhotoMenu && (
        <div
          onClick={(e) => { e.stopPropagation(); setShowPhotoMenu(false); }}
          style={{
            position: 'fixed', inset: 0,
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            zIndex: 300,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: 480,
              background: C.surface, borderRadius: '20px 20px 0 0',
              padding: '20px 20px 32px',
              display: 'flex', flexDirection: 'column', gap: 10,
            }}
          >
            <p style={{ fontSize: 13, fontWeight: 600, color: C.muted, margin: '0 0 4px', textAlign: 'center' }}>
              프로필 사진 변경
            </p>
            <button
              onClick={() => handlePhotoSource('camera')}
              style={{
                padding: '14px 0', borderRadius: 14,
                background: C.raised, border: `1px solid ${C.border}`,
                color: C.text, fontSize: 15, fontWeight: 600, cursor: 'pointer',
              }}
            >
              카메라로 촬영
            </button>
            <button
              onClick={() => handlePhotoSource('gallery')}
              style={{
                padding: '14px 0', borderRadius: 14,
                background: C.raised, border: `1px solid ${C.border}`,
                color: C.text, fontSize: 15, fontWeight: 600, cursor: 'pointer',
              }}
            >
              갤러리에서 선택
            </button>
            <button
              onClick={() => setShowPhotoMenu(false)}
              style={{
                padding: '14px 0', borderRadius: 14,
                background: 'transparent', border: 'none',
                color: C.muted, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                marginTop: 2,
              }}
            >
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function RenameSeasonModal({ initialLabel, onSave, onClose }) {
  const [label, setLabel] = useState(initialLabel);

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
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 360,
          background: C.surface, borderRadius: 20, padding: '24px',
        }}
      >
        <p style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: '0 0 16px' }}>시즌 이름 수정</p>
        <input
          autoFocus
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && label.trim()) onSave(label.trim()); }}
          style={{
            width: '100%', boxSizing: 'border-box',
            background: C.raised, border: `1px solid ${C.border}`, borderRadius: 10,
            padding: '10px 12px', fontSize: 14, color: C.text, outline: 'none',
            marginBottom: 16,
          }}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1, background: 'transparent', border: `1px solid ${C.border}`,
              borderRadius: 12, padding: '12px', fontSize: 14, fontWeight: 700,
              color: C.sub, cursor: 'pointer',
            }}
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => label.trim() && onSave(label.trim())}
            disabled={!label.trim()}
            style={{
              flex: 1, background: C.accent, border: 'none',
              borderRadius: 12, padding: '12px', fontSize: 14, fontWeight: 700,
              color: C.accentInk, cursor: label.trim() ? 'pointer' : 'default',
              opacity: label.trim() ? 1 : 0.5,
            }}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}

function NewSeasonModal({ currentYear, onSave, onClose }) {
  const [label, setLabel] = useState(`${currentYear} 시즌`);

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
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 360,
          background: C.surface, borderRadius: 20, padding: '24px',
        }}
      >
        <p style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: '0 0 6px' }}>새 시즌 시작</p>
        <p style={{ fontSize: 13, color: C.muted, margin: '0 0 16px', lineHeight: 1.6 }}>
          현재 기록을 저장하고 새 시즌을 시작합니다.<br />선수 기록은 0부터 다시 집계돼요.
        </p>
        <input
          autoFocus
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && label.trim()) onSave(label.trim()); }}
          placeholder="시즌 이름 (예: 2026 시즌)"
          style={{
            width: '100%', boxSizing: 'border-box',
            background: C.raised, border: `1px solid ${C.border}`, borderRadius: 10,
            padding: '10px 12px', fontSize: 14, color: C.text, outline: 'none',
            marginBottom: 16,
          }}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1, background: 'transparent', border: `1px solid ${C.border}`,
              borderRadius: 12, padding: '12px', fontSize: 14, fontWeight: 700,
              color: C.sub, cursor: 'pointer',
            }}
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => label.trim() && onSave(label.trim())}
            disabled={!label.trim()}
            style={{
              flex: 1, background: C.accent, border: 'none',
              borderRadius: 12, padding: '12px', fontSize: 14, fontWeight: 700,
              color: C.accentInk, cursor: label.trim() ? 'pointer' : 'default',
              opacity: label.trim() ? 1 : 0.5,
            }}
          >
            시작
          </button>
        </div>
      </div>
    </div>
  );
}
