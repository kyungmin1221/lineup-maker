import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { C } from '../constants';

export default function Bench({
  bench,
  onAddToPitch,
  onDeleteFromSquad,
  onAddPlayer,
  readOnly,
}) {
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null); // { id, name }

  const handleAdd = () => {
    if (!name.trim()) return;
    onAddPlayer(name.trim(), '-');
    setName('');
  };

  return (
    <div style={{ padding: '20px 24px 0' }}>
      {/* label */}
      <p
        style={{
          fontSize: 11,
          fontWeight: 600,
          color: C.muted,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          marginBottom: 12,
        }}
      >
        대기 선수{' '}
        {bench.length > 0 && (
          <span style={{ color: C.blueBright }}>{bench.length}</span>
        )}
      </p>

      {/* chips */}
      {bench.length > 0 ? (
        <div
          style={{
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            paddingBottom: 4,
          }}
        >
          {bench.map((p) => (
            <div
              key={p.id}
              onClick={() => !readOnly && onAddToPitch(p)}
              style={{
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 12px 7px 8px',
                borderRadius: 12,
                background: C.surface,
                border: `1px solid ${C.border}`,
                cursor: readOnly ? 'default' : 'pointer',
              }}
            >
              {/* substitute badge */}
              <span
                style={{
                  height: 24,
                  borderRadius: 6,
                  padding: '0 6px',
                  background: C.raised,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  fontWeight: 700,
                  color: C.blueLight,
                  flexShrink: 0,
                }}
              >
                교체
              </span>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 500,
                  color: C.text,
                  whiteSpace: 'nowrap',
                }}
              >
                {p.name}
              </span>
              {!readOnly && (
                <X
                  size={12}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDelete({ id: p.id, name: p.name });
                  }}
                  style={{
                    color: C.muted,
                    cursor: 'pointer',
                    flexShrink: 0,
                    marginLeft: 2,
                  }}
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <p style={{ fontSize: 13, color: C.muted, paddingBottom: 4 }}>
          전원 필드에 배치됨
        </p>
      )}

      {/* add player form */}
      {!readOnly && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            marginTop: 12,
            borderRadius: 12,
            background: C.surface,
            border: `1px solid ${C.border}`,
            overflow: 'hidden',
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
            placeholder="선수 이름을 입력하세요"
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              padding: '12px 14px',
              fontSize: 14,
              color: C.text,
            }}
          />
          <button
            onClick={handleAdd}
            style={{
              width: 44,
              height: 44,
              background: C.blue,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Plus size={18} color="#fff" />
          </button>
        </div>
      )}
      {/* delete confirmation modal */}
      {confirmDelete && (
        <div
          onClick={() => setConfirmDelete(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              borderRadius: 16,
              padding: '24px 20px 20px',
              width: 280,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <p style={{ fontSize: 15, fontWeight: 700, color: C.text, margin: 0 }}>
              선수 삭제
            </p>
            <p style={{ fontSize: 13, color: C.muted, margin: 0, lineHeight: 1.5 }}>
              <span style={{ color: C.text, fontWeight: 600 }}>{confirmDelete.name}</span> 선수를
              명단에서 삭제할까요?
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button
                onClick={() => setConfirmDelete(null)}
                style={{
                  flex: 1,
                  padding: '10px 0',
                  borderRadius: 10,
                  border: `1px solid ${C.border}`,
                  background: C.raised,
                  color: C.muted,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                취소
              </button>
              <button
                onClick={() => {
                  onDeleteFromSquad(confirmDelete.id);
                  setConfirmDelete(null);
                }}
                style={{
                  flex: 1,
                  padding: '10px 0',
                  borderRadius: 10,
                  border: 'none',
                  background: '#e53935',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
