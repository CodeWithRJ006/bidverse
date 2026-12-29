const KEY_TOKEN = 'bidverse_session_token';
const KEY_NICK = 'bidverse_nickname';
const KEY_AVATAR = 'bidverse_avatar';
const KEY_ROOM = 'bidverse_room_code';
const KEY_MUTE = 'bidverse_muted';

export const AVATAR_OPTIONS = ['🦊', '🐯', '🦁', '🐼', '🦅', '🐉', '🤖', '👑', '⚡', '🔥', '💎', '🎯'];

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOrCreateSessionToken(): string {
  let token = localStorage.getItem(KEY_TOKEN);
  if (!token || token.length < 16) {
    token = generateToken();
    localStorage.setItem(KEY_TOKEN, token);
  }
  return token;
}

export function getSavedProfile(): { nickname: string; avatar: string; roomCode: string } {
  return {
    nickname: localStorage.getItem(KEY_NICK) ?? '',
    avatar: localStorage.getItem(KEY_AVATAR) ?? '🦊',
    roomCode: localStorage.getItem(KEY_ROOM) ?? '',
  };
}

export function saveProfile(nickname: string, avatar: string): void {
  localStorage.setItem(KEY_NICK, nickname);
  localStorage.setItem(KEY_AVATAR, avatar);
}

export function saveLastRoomCode(code: string): void {
  if (code) {
    localStorage.setItem(KEY_ROOM, code.toUpperCase());
  } else {
    localStorage.removeItem(KEY_ROOM);
  }
}

export function getMuted(): boolean {
  return localStorage.getItem(KEY_MUTE) === 'true';
}

export function setMuted(muted: boolean): void {
  localStorage.setItem(KEY_MUTE, muted ? 'true' : 'false');
}
