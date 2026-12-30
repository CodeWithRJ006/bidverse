import type { Character, ChatMessage, LotState, PublicRoomSnapshot } from '@bidverse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getOrCreateSessionToken, saveLastRoomCode } from '../lib/session';
import { emitAck, getSocket } from '../lib/socket';
import { sound } from '../lib/sound';

export interface ClosedLotBanner {
  lotId: string;
  outcome: 'SOLD' | 'UNSOLD' | 'SKIPPED';
  winnerName?: string;
  amount?: number;
  character: Character;
}

export interface FloatingReaction {
  id: string;
  playerId: string;
  nickname: string;
  emoji: string;
}

export function useRoom() {
  const [connected, setConnected] = useState<boolean>(getSocket().connected);
  const [snapshot, setSnapshot] = useState<PublicRoomSnapshot | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [closedBanner, setClosedBanner] = useState<ClosedLotBanner | null>(null);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [takenOverMsg, setTakenOverMsg] = useState<string | null>(null);
  const [kickedMsg, setKickedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const snapshotRef = useRef<PublicRoomSnapshot | null>(null);
  snapshotRef.current = snapshot;

  const updateClock = useCallback((serverTime?: number) => {
    if (typeof serverTime === 'number') {
      setClockOffsetMs(serverTime - Date.now());
    }
  }, []);

  useEffect(() => {
    const socket = getSocket();

    const onConnect = async () => {
      setConnected(true);
      const current = snapshotRef.current;
      if (current) {
        const res = await emitAck<{
          playerId: string;
          snapshot: PublicRoomSnapshot;
          serverTime: number;
        }>('room:reconnect', {
          code: current.code,
          sessionToken: getOrCreateSessionToken(),
        });
        if (res.ok && res.data) {
          setPlayerId(res.data.playerId);
          setSnapshot(res.data.snapshot);
          updateClock(res.data.serverTime);
        }
      }
    };

    const onDisconnect = () => {
      setConnected(false);
    };

    const onSnapshot = (payload: { snapshot: PublicRoomSnapshot; serverTime: number }) => {
      setSnapshot(payload.snapshot);
      updateClock(payload.serverTime);
    };

    const onLotStarted = (payload: { lot: LotState; serverTime: number }) => {
      updateClock(payload.serverTime);
      setSnapshot((prev) =>
        prev ? { ...prev, phase: 'AUCTION', round: payload.lot.round, currentLot: payload.lot } : prev,
      );
    };

    const onLotUpdated = (payload: { lot: LotState; serverTime: number }) => {
      updateClock(payload.serverTime);
      sound.playBid();
      setSnapshot((prev) => (prev ? { ...prev, currentLot: payload.lot } : prev));
    };

    const onLotRestarted = (payload: { lot: LotState; serverTime: number }) => {
      updateClock(payload.serverTime);
      setSnapshot((prev) => (prev ? { ...prev, currentLot: payload.lot } : prev));
    };

    const onLotClosed = (payload: {
      lotId: string;
      outcome: 'SOLD' | 'UNSOLD' | 'SKIPPED';
      winnerId?: string;
      amount?: number;
      character: Character;
      serverTime: number;
    }) => {
      updateClock(payload.serverTime);
      if (payload.outcome === 'SOLD') {
        sound.playSold();
      } else {
        sound.playGavel();
      }
      const winnerName = payload.winnerId
        ? snapshotRef.current?.players.find((p) => p.id === payload.winnerId)?.nickname
        : undefined;
      setClosedBanner({
        lotId: payload.lotId,
        outcome: payload.outcome,
        winnerName,
        amount: payload.amount,
        character: payload.character,
      });
      setTimeout(() => {
        setClosedBanner((cur) => (cur?.lotId === payload.lotId ? null : cur));
      }, 1900);
    };

    const onPaused = (payload: { pausedRemainingMs: number }) => {
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              phase: 'PAUSED',
              currentLot: prev.currentLot
                ? { ...prev.currentLot, pausedRemainingMs: payload.pausedRemainingMs }
                : null,
            }
          : prev,
      );
    };

    const onResumed = (payload: { endsAt: number; serverTime: number }) => {
      updateClock(payload.serverTime);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              phase: 'AUCTION',
              currentLot: prev.currentLot
                ? { ...prev.currentLot, endsAt: payload.endsAt, pausedRemainingMs: null }
                : null,
            }
          : prev,
      );
    };

    const onReaction = (payload: { playerId: string; nickname: string; emoji: string }) => {
      const id = `${Date.now()}-${Math.random()}`;
      setReactions((prev) => [...prev.slice(-8), { id, ...payload }]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== id));
      }, 2400);
    };

    const onChat = (msg: ChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-79), msg]);
    };

    const onTakenOver = (payload: { message: string }) => {
      setTakenOverMsg(payload.message);
    };

    const onKicked = (payload: { message: string }) => {
      setKickedMsg(payload.message);
      setSnapshot(null);
      setPlayerId(null);
      saveLastRoomCode('');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:snapshot', onSnapshot);
    socket.on('lot:started', onLotStarted);
    socket.on('lot:updated', onLotUpdated);
    socket.on('lot:restarted', onLotRestarted);
    socket.on('lot:closed', onLotClosed);
    socket.on('auction:paused', onPaused);
    socket.on('auction:resumed', onResumed);
    socket.on('reaction:broadcast', onReaction);
    socket.on('chat:broadcast', onChat);
    socket.on('session:takenOver', onTakenOver);
    socket.on('player:kicked', onKicked);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:snapshot', onSnapshot);
      socket.off('lot:started', onLotStarted);
      socket.off('lot:updated', onLotUpdated);
      socket.off('lot:restarted', onLotRestarted);
      socket.off('lot:closed', onLotClosed);
      socket.off('auction:paused', onPaused);
      socket.off('auction:resumed', onResumed);
      socket.off('reaction:broadcast', onReaction);
      socket.off('chat:broadcast', onChat);
      socket.off('session:takenOver', onTakenOver);
      socket.off('player:kicked', onKicked);
    };
  }, [updateClock]);

  const enterRoom = useCallback(
    (data: { code: string; playerId: string; snapshot: PublicRoomSnapshot; serverTime: number }) => {
      setPlayerId(data.playerId);
      setSnapshot(data.snapshot);
      updateClock(data.serverTime);
      saveLastRoomCode(data.code);
      setTakenOverMsg(null);
      setKickedMsg(null);
      setErrorMsg(null);
    },
    [updateClock],
  );

  const leaveLocalRoom = useCallback(() => {
    setSnapshot(null);
    setPlayerId(null);
    setChatMessages([]);
    saveLastRoomCode('');
  }, []);

  return {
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
  };
}
