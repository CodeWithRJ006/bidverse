import type { PublicRoomSnapshot, ThemeId } from '@bidverse/shared';
import { useEffect, useState } from 'react';
import { ChatWidget } from './components/ChatWidget';
import { useRoom } from './hooks/useRoom';
import {
  getOrCreateSessionToken,
  getSavedProfile,
  saveProfile,
} from './lib/session';
import { emitAck, getSocket, newRequestId } from './lib/socket';
import { AuctionScreen } from './screens/AuctionScreen';
import { CreateJoinScreen } from './screens/CreateJoinScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ListPreviewScreen } from './screens/ListPreviewScreen';
import { LobbyScreen } from './screens/LobbyScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { StatsScreen } from './screens/StatsScreen';

export function App() {
  const {
    connected,
    snapshot,
    playerId,
    clockOffsetMs,
    closedBanner,
    reactions,
    chatMessages,
    takenOverMsg,
    kickedMsg,
    errorMsg,
    setErrorMsg,
    enterRoom,
    leaveLocalRoom,
  } = useRoom();

  const saved = getSavedProfile();
  const [view, setView] = useState<'home' | 'create' | 'join' | 'stats'>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'stats') return 'stats';
    return params.get('room') ? 'join' : 'home';
  });

  useEffect(() => {
    void fetch('/api/analytics/visit', { method: 'POST' }).catch(() => undefined);
  }, []);
  const [inviteCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').toUpperCase();
  });
  const [pending, setPending] = useState(false);

  // Auto-rejoin if invite link is not present and we have a saved room? Keep explicit via Home button
  // so multiple tabs on localhost can easily create/join separate rooms.
  useEffect(() => {
    if (inviteCode && !snapshot) {
      setView('join');
    }
  }, [inviteCode, snapshot]);

  const handleCreateOrJoin = async (params: {
    nickname: string;
    avatar: string;
    code?: string;
    controllerOnly?: boolean;
  }) => {
    setPending(true);
    setErrorMsg(null);
    saveProfile(params.nickname, params.avatar);
    const sessionToken = getOrCreateSessionToken();

    try {
      const event = view === 'create' ? 'room:create' : 'room:join';
      const payload =
        view === 'create'
          ? {
              nickname: params.nickname,
              avatar: params.avatar,
              sessionToken,
              controllerOnly: params.controllerOnly,
            }
          : {
              code: params.code,
              nickname: params.nickname,
              avatar: params.avatar,
              sessionToken,
            };

      const res = await emitAck<{
        code: string;
        playerId: string;
        snapshot: PublicRoomSnapshot;
        serverTime: number;
      }>(event, payload);

      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? 'Unable to connect to room');
        return;
      }
      enterRoom(res.data);
    } finally {
      setPending(false);
    }
  };

  const handleRejoin = async (code: string) => {
    setPending(true);
    setErrorMsg(null);
    try {
      const res = await emitAck<{
        code: string;
        playerId: string;
        snapshot: PublicRoomSnapshot;
        serverTime: number;
      }>('room:reconnect', {
        code,
        sessionToken: getOrCreateSessionToken(),
      });
      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? 'Could not rejoin room');
        return;
      }
      enterRoom(res.data);
    } finally {
      setPending(false);
    }
  };

  const runAction = async (event: string, payload: unknown = {}, timeoutMs?: number) => {
    setPending(true);
    setErrorMsg(null);
    try {
      const res = await emitAck(event, payload, timeoutMs);
      if (!res.ok && res.error) {
        setErrorMsg(res.error);
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090a0f] text-slate-100">
      {/* Connection / Takeover / Kicked notices */}
      {!connected && (
        <div className="bg-amber-500/20 border-b border-amber-400/40 px-4 py-1.5 text-center text-xs text-amber-200">
          Reconnecting to BidVerse server…
        </div>
      )}
      {takenOverMsg && (
        <div className="bg-rose-500/20 border-b border-rose-500/40 px-4 py-2 text-center text-xs text-rose-200">
          {takenOverMsg} — this tab is no longer active.
        </div>
      )}
      {kickedMsg && (
        <div className="bg-rose-500/20 border-b border-rose-500/40 px-4 py-2 text-center text-xs text-rose-200">
          {kickedMsg}
        </div>
      )}

      {!snapshot || !playerId ? (
        view === 'stats' ? (
          <StatsScreen onBack={() => setView('home')} />
        ) : view === 'home' ? (
          <HomeScreen
            lastRoomCode={saved.roomCode}
            onCreateClick={() => {
              setErrorMsg(null);
              setView('create');
            }}
            onJoinClick={() => {
              setErrorMsg(null);
              setView('join');
            }}
            onRejoinClick={(code) => void handleRejoin(code)}
          />
        ) : (
          <CreateJoinScreen
            mode={view}
            initialNickname={saved.nickname}
            initialAvatar={saved.avatar}
            initialCode={inviteCode}
            pending={pending}
            error={errorMsg}
            onBack={() => {
              setErrorMsg(null);
              setView('home');
            }}
            onSubmit={handleCreateOrJoin}
          />
        )
      ) : snapshot.phase === 'LOBBY' ? (
        <LobbyScreen
          snapshot={snapshot}
          myId={playerId}
          pending={pending}
          error={errorMsg}
          onSetSquadSize={(squadSize) => runAction('room:setSquadSize', { squadSize })}
          onSelectTheme={async (themeId: ThemeId, customTopic?: string) => {
            await runAction('room:selectTheme', { themeId, customTopic });
          }}
          onGenerateList={(customTopic?: string) =>
            runAction('room:generateList', customTopic ? { customTopic } : {}, 60_000)
          }
          onOpenManualList={async () => {
            await runAction('room:updatePool', {
              action: 'replaceAll',
              characters: snapshot.pool,
            });
            // Transition to PREVIEW by applying empty list if still in LOBBY
          }}
          onLeave={leaveLocalRoom}
        />
      ) : snapshot.phase === 'PREVIEW' ? (
        <ListPreviewScreen
          snapshot={snapshot}
          myId={playerId}
          pending={pending}
          error={errorMsg}
          onUpdatePool={(update) => runAction('room:updatePool', update)}
          onRegenerate={() => runAction('room:generateList', {}, 60_000)}
          onStartAuction={() => runAction('room:startAuction')}
        />
      ) : snapshot.phase === 'RESULTS' ? (
        <ResultsScreen
          snapshot={snapshot}
          myId={playerId}
          pending={pending}
          onVote={(targetPlayerId) =>
            runAction('results:voteBestSquad', { targetPlayerId })
          }
          onRematch={() => runAction('room:rematch')}
        />
      ) : (
        <AuctionScreen
          snapshot={snapshot}
          myId={playerId}
          clockOffsetMs={clockOffsetMs}
          closedBanner={closedBanner}
          reactions={reactions}
          pending={pending}
          error={errorMsg}
          onBid={(amount) =>
            runAction('auction:bid', {
              lotId: snapshot.currentLot?.lotId,
              requestId: newRequestId(),
              amount,
            })
          }
          onPass={() =>
            runAction('auction:pass', {
              lotId: snapshot.currentLot?.lotId,
              requestId: newRequestId(),
            })
          }
          onBackIn={() =>
            runAction('auction:backIn', {
              lotId: snapshot.currentLot?.lotId,
              requestId: newRequestId(),
            })
          }
          onHostControl={(action, targetPlayerId, characterId, character) =>
            runAction('host:control', { action, targetPlayerId, characterId, character })
          }
          onSendReaction={(emoji) => {
            getSocket().emit('reaction:send', { emoji });
          }}
        />
      )}

      {snapshot && playerId && (
        <ChatWidget
          messages={chatMessages}
          myId={playerId}
          stealthMode={Boolean(snapshot.stealthMode)}
          onSend={(text) => {
            getSocket().emit('chat:send', { text });
          }}
        />
      )}
    </div>
  );
}
export default App;
