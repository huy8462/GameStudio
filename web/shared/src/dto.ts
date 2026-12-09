// DTO dùng chung api ↔ app (MOD-WEB-01; DTO-WEB-02, 03, 04; TBL-WEB-12; CR-13 cho phần tiếp nhận qua cầu nối).
import type { ProposalView } from './editor/proposal.js';
import type { RelayRequest } from './bridge.js';
import type { GamePerm, GameStatus, SysRole } from './permissions.js';

/** DTO-WEB-02. */
export interface Page<T> {
  items: T[];
  next?: string;
}

/** DTO-WEB-03 (CR-13: bỏ aiUsdPerDay/aiUsedToday phần Claude; chi phí Claude thuộc tài khoản người dùng). */
export interface Me {
  id: string;
  email: string;
  name: string;
  role: SysRole;
  quota: { concurrentJobs: number; storageGb: number; maxGames: number; games: number };
}

/** DTO-WEB-04 (rút gọn ở W1: chưa có build, khoá, ảnh đại diện). */
export interface GameSummary {
  id: string;
  name: string;
  status: GameStatus;
  ownerId: string;
  myPerm: GamePerm | null;
  currentVersion: number;
  updatedAt: string;
  /** W2 FR-WEB-60: giai đoạn tiến độ từ đệm (null = chưa tính) và số việc còn treo. */
  stage?: string | null;
  pending?: number;
}

export type ChatKind = 'user' | 'ai' | 'proposal' | 'job' | 'system';

/** TBL-WEB-12. Thân tin AI hiển thị bằng text node (FR-WEB-46). */
export interface ChatMessage {
  id: string;
  gameId: string | null;
  intakeId: string | null;
  authorId: string | null;
  kind: ChatKind;
  body: string;
  /** W3: id đề xuất (kind 'proposal') hoặc tin gốc (kind 'ai'). */
  refId?: string | null;
  createdAt: string;
}

export interface IntakeQuestion {
  id: string;
  text: string;
  choices?: { id: string; label: string }[];
  required?: boolean;
}

/** Kết quả một bước tiếp nhận qua web (EP-WEB-04…06 + CR-13 relay). */
export interface IntakeStepView {
  sessionId: string;
  status: 'ChoCauNoi' | 'ChoTraLoi' | 'ChoXacNhan' | 'DaXacNhan' | 'Loi';
  /** Có khi status = ChoCauNoi: trình duyệt chuyển cho cầu nối rồi gửi kết quả về EP-WEB-57. */
  pending?: RelayRequest;
  questions?: IntakeQuestion[];
  briefMd?: string;
  gameId?: string;
  error?: { code: string; message: string };
}

/** Trả lời chat (EP-WEB-10). */
export interface ChatReply {
  message: ChatMessage;
  reply?: ChatMessage;
  pending?: RelayRequest;
  relayId?: string;
  /** W3: thẻ đề xuất thay đổi tạo từ tin này (FR-WEB-12). */
  proposal?: ProposalView;
}

export interface InviteView {
  id: string;
  email: string;
  role: SysRole;
  status: 'ChuaDung' | 'DaDung' | 'DaHuy';
  createdAt: string;
}

export interface UserView {
  id: string;
  email: string;
  name: string;
  role: SysRole;
  status: 'HoatDong' | 'BiKhoa';
  lastLoginAt: string | null;
}

/** EP-WEB-37 (CR-13): chỉ dịch vụ của ai-gateway (Gemini, ElevenLabs); không bao giờ có khoá. */
export interface AiConfigView {
  task: string;
  provider: 'gemini' | 'elevenlabs';
  model: string;
  rpm: number;
  enabled: boolean;
  priceUnit: number | null;
  configured: boolean;
}
