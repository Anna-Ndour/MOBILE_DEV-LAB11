import type { Message } from "@/types/message";

export type MessageKind = "text" | "photo" | "location";

export interface UserRow {
  id: string;
  name: string;
  program: string | null;
  avatar_url: string | null;
  /**
   * TODO(Member 3): Populate via `updateUserPushToken(userId, pushToken)` in
   * `src/services/database.ts` after registering for Expo Push Notifications.
   */
  push_token: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationRow {
  id: string;
  title: string | null;
  participant_ids: string[];
  last_message_text: string | null;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  kind: MessageKind;
  text: string | null;
  uri: string | null;
  latitude: number | null;
  longitude: number | null;
  approximate: boolean | null;
  created_at: string;
}

export type NewTextMessageInput = {
  conversationId: string;
  senderId: string;
  kind: "text";
  text: string;
};

export type NewPhotoMessageInput = {
  conversationId: string;
  senderId: string;
  kind: "photo";
  uri: string;
};

export type NewLocationMessageInput = {
  conversationId: string;
  senderId: string;
  kind: "location";
  latitude: number;
  longitude: number;
  approximate: boolean;
};

export type NewMessageInput =
  | NewTextMessageInput
  | NewPhotoMessageInput
  | NewLocationMessageInput;

export interface TypingStatusPayload {
  conversationId: string;
  userId: string;
  isTyping: boolean;
  updatedAt: string;
}

/**
 * Maps a Supabase `messages` row into the UI `Message` union type consumed by
 * `src/components/Bubble.tsx` and the chat screen.
 */
export function mapMessageRowToUiMessage(
  row: MessageRow,
  currentUserId: string
): Message {
  const mine = row.sender_id === currentUserId;

  if (row.kind === "photo") {
    return {
      id: row.id,
      kind: "photo",
      uri: row.uri ?? "",
      mine,
    };
  }

  if (row.kind === "location") {
    return {
      id: row.id,
      kind: "location",
      latitude: row.latitude ?? 0,
      longitude: row.longitude ?? 0,
      approximate: Boolean(row.approximate),
      mine,
    };
  }

  return {
    id: row.id,
    kind: "text",
    text: row.text ?? "",
    mine,
  };
}
