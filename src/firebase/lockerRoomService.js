import {
  doc, getDoc, setDoc, updateDoc, deleteDoc,
  collection, query, where, or, getDocs, onSnapshot, arrayUnion,
  serverTimestamp,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from './config';
import { buildArchiveDelta, mergeArchivedRecord } from '../lib/teamStats';

function generateId() {
  return Math.random().toString(36).slice(2, 10);
}

export async function createLockerRoom(name, ownerId) {
  const id = generateId();
  await setDoc(doc(db, 'lockerRooms', id), {
    id,
    name,
    players: [],
    ownerId,
    memberIds: [ownerId],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

// 공유 링크로 들어온 사용자를 관리자(memberIds)로 합류시킴 — 삭제 권한은 여전히 ownerId만 보유
export async function joinLockerRoom(id, uid) {
  await updateDoc(doc(db, 'lockerRooms', id), { memberIds: arrayUnion(uid) });
}

export async function getLockerRoom(id) {
  const snap = await getDoc(doc(db, 'lockerRooms', id));
  return snap.exists() ? snap.data() : null;
}

export async function updateLockerRoom(id, data) {
  await updateDoc(doc(db, 'lockerRooms', id), { ...data, updatedAt: serverTimestamp() });
}

export async function deleteLockerRoom(id) {
  await deleteDoc(doc(db, 'lockerRooms', id));
}

// 라인업이 삭제되기 직전, 그 안의 기록을 팀 문서에 보관 — 라인업이 사라져도 팀 통계에는 남음
// lineup: 전체 라인업 문서 (record + quarters 포함)
export async function archiveLineupRecord(teamId, lineup) {
  const ref = doc(db, 'lockerRooms', teamId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const current = snap.data().archivedRecord || {};
  const delta = buildArchiveDelta(lineup);
  await updateDoc(ref, { archivedRecord: mergeArchivedRecord(current, delta) });
}

// 경기 기록(시즌 전적) 하나 추가 — 라인업/쿼터와 무관하게 독립적으로 관리
export async function addMatch(id, match) {
  const ref = doc(db, 'lockerRooms', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const matches = [...(snap.data().matches || []), match];
  await updateDoc(ref, { matches, updatedAt: serverTimestamp() });
}

export async function deleteMatch(id, matchId) {
  const ref = doc(db, 'lockerRooms', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const matches = (snap.data().matches || []).filter((m) => m.id !== matchId);
  await updateDoc(ref, { matches, updatedAt: serverTimestamp() });
}

export async function updateMatch(id, match) {
  const ref = doc(db, 'lockerRooms', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const matches = (snap.data().matches || []).map((m) => m.id === match.id ? match : m);
  await updateDoc(ref, { matches, updatedAt: serverTimestamp() });
}

// 선수 프로필 사진을 Storage에 업로드하고 download URL 반환
export async function uploadPlayerPhoto(teamId, playerId, blob) {
  const storageRef = ref(storage, `players/${teamId}/${playerId}`);
  await uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
  return getDownloadURL(storageRef);
}

// 현재 시즌을 pastSeasons에 보관하고 새 시즌을 시작
// finalStats: 시즌 종료 시점 선수별 최종 기록 스냅샷
export async function startNewSeason(id, { label, finalStats, matchesSnapshot, newBaseline }) {
  const ref = doc(db, 'lockerRooms', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const pastSeasons = snap.data().pastSeasons || [];
  const newPastSeason = {
    id: generateId(),
    label,
    matches: matchesSnapshot,
    finalStats,
    endedAt: Date.now(),
  };
  await updateDoc(ref, {
    pastSeasons: [...pastSeasons, newPastSeason],
    statsBaseline: newBaseline,
    matches: [],
    updatedAt: serverTimestamp(),
  });
}

export async function renamePastSeason(teamId, seasonId, newLabel) {
  const ref = doc(db, 'lockerRooms', teamId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const pastSeasons = (snap.data().pastSeasons || []).map(s =>
    s.id === seasonId ? { ...s, label: newLabel } : s
  );
  await updateDoc(ref, { pastSeasons, updatedAt: serverTimestamp() });
}

// 실시간 구독 - unsubscribe 함수 반환
export function subscribeToLockerRoom(id, callback) {
  const ref = doc(db, 'lockerRooms', id);
  return onSnapshot(ref, (snap) => {
    callback(snap.exists() ? snap.data() : null);
  });
}

// 내가 만든(ownerId) 라커룸 + 합류한(memberIds) 라커룸을 모두 반환
// (구버전 라커룸은 memberIds가 없어서 ownerId 조건으로만 잡힘)
export async function findMyLockerRooms(uid) {
  const q = query(
    collection(db, 'lockerRooms'),
    or(where('ownerId', '==', uid), where('memberIds', 'array-contains', uid))
  );
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      name: data.name || '',
      players: data.players || [],
      ownerId: data.ownerId || null,
      updatedAt: data.updatedAt?.toMillis?.() ?? 0,
    };
  });
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items;
}
