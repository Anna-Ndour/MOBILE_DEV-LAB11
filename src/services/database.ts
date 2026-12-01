import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/services/supabase";
import { sendPushNotificationToUsers } from "@/services/notifications";
import type {
  ConversationRow,
  MessageRow,
  NewMessageInput,
  TypingStatusPayload,
  UserRow,
} from "@/types/database";

export async function getUserById(userId: string): Promise<UserRow | null> {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch user "${userId}": ${error.message}`);
  }

  return data as UserRow | null;
}

export async function getAllUsers(): Promise<UserRow[]> {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .order("name", { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch users list: ${error.message}`);
  }

  return (data ?? []) as UserRow[];
}

export async function getUsersByIds(userIds: string[]): Promise<UserRow[]> {
  if (userIds.length === 0) return [];

  const { data, error } = await supabase
    .from("users")
    .select("*")
    .in("id", userIds);

  if (error) {
    throw new Error(`Failed to fetch users: ${error.message}`);
  }

  return (data ?? []) as UserRow[];
}

export async function upsertUser(
  user: Pick<UserRow, "id" | "name"> &
    Partial<Pick<UserRow, "program" | "avatar_url" | "push_token">>
): Promise<UserRow> {
  const { data, error } = await supabase
    .from("users")
    .upsert(
      {
        ...user,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    )
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to upsert user "${user.id}": ${error.message}`);
  }

  return data as UserRow;
}

export async function updateUserPushToken(
  userId: string,
  pushToken: string | null
): Promise<UserRow> {
  const { data, error } = await supabase
    .from("users")
    .update({
      push_token: pushToken,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .select()
    .single();

  if (error) {
    throw new Error(
      `Failed to update push_token for user "${userId}": ${error.message}`
    );
  }

  return data as UserRow;
}

export async function getConversationsForUser(
  userId: string
): Promise<ConversationRow[]> {
  const { data, error } = await supabase
    .from("conversations")
    .select("*")
    .contains("participant_ids", [userId])
    .order("last_message_at", { ascending: false, nullsFirst: false });

  if (error) {
    throw new Error(
      `Failed to load conversations for user "${userId}": ${error.message}`
    );
  }

  return (data ?? []) as ConversationRow[];
}

export async function getOrCreateConversation(
  participantIds: string[],
  title?: string
): Promise<ConversationRow> {
  const sortedIds = Array.from(new Set(participantIds)).sort();

  const { data: existing, error: lookupError } = await supabase
    .from("conversations")
    .select("*")
    .contains("participant_ids", sortedIds);

  if (lookupError) {
    throw new Error(
      `Failed to look up conversation: ${lookupError.message}`
    );
  }

  const exactMatch = ((existing ?? []) as ConversationRow[]).find(
    (conv) =>
      conv.participant_ids.length === sortedIds.length &&
      [...conv.participant_ids].sort().every((id, idx) => id === sortedIds[idx])
  );

  if (exactMatch) {
    return exactMatch;
  }

  const { data: created, error: createError } = await supabase
    .from("conversations")
    .insert({
      title: title ?? null,
      participant_ids: sortedIds,
    })
    .select()
    .single();

  if (createError) {
    throw new Error(
      `Failed to create conversation: ${createError.message}`
    );
  }

  return created as ConversationRow;
}

export async function getMessages(
  conversationId: string,
  limit = 100
): Promise<MessageRow[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(
      `Failed to load messages for conversation "${conversationId}": ${error.message}`
    );
  }

  return (data ?? []) as MessageRow[];
}

function getPreviewText(input: NewMessageInput): string {
  if (input.kind === "text") return input.text;
  if (input.kind === "photo") return "📷 Photo";
  return "📍 Location";
}

export async function sendMessage(input: NewMessageInput): Promise<MessageRow> {
  const payload: Omit<MessageRow, "id" | "created_at"> = {
    conversation_id: input.conversationId,
    sender_id: input.senderId,
    kind: input.kind,
    text: input.kind === "text" ? input.text : null,
    uri: input.kind === "photo" ? input.uri : null,
    latitude: input.kind === "location" ? input.latitude : null,
    longitude: input.kind === "location" ? input.longitude : null,
    approximate: input.kind === "location" ? input.approximate : null,
  };

  const { data, error } = await supabase
    .from("messages")
    .insert(payload)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to send message: ${error.message}`);
  }

  const insertedMessage = data as MessageRow;

  const previewText = getPreviewText(input);

  // Best-effort update of conversation metadata for conversation list previews.
  const { error: convError } = await supabase
    .from("conversations")
    .update({
      last_message_text: previewText,
      last_message_at: insertedMessage.created_at,
      updated_at: insertedMessage.created_at,
    })
    .eq("id", input.conversationId);

  if (convError) {
    console.warn(
      `[Database] Message saved, but failed to update conversation preview: ${convError.message}`
    );
  }

  // Trigger remote push notification to the other participants in `input.conversationId`
  // as a non-blocking best-effort call so push errors never block message insertion.
  void (async () => {
    try {
      const [{ data: convData, error: convFetchError }, sender] =
        await Promise.all([
          supabase
            .from("conversations")
            .select("participant_ids")
            .eq("id", input.conversationId)
            .maybeSingle(),
          getUserById(input.senderId).catch(() => null),
        ]);

      if (convFetchError || !convData) {
        return;
      }

      const participantIds = (
        (convData as Pick<ConversationRow, "participant_ids">)
          .participant_ids ?? []
      ).filter((id) => id !== input.senderId);

      if (participantIds.length === 0) {
        return;
      }

      const senderName = sender?.name ?? "New Message";

      await sendPushNotificationToUsers({
        recipientUserIds: participantIds,
        title: senderName,
        body: previewText,
        data: {
          conversationId: input.conversationId,
          senderId: input.senderId,
          senderName,
          messageId: insertedMessage.id,
        },
      });
    } catch (pushError) {
      console.warn(
        "[Database] Non-blocking push notification trigger failed:",
        pushError
      );
    }
  })();

  return insertedMessage;
}

export function subscribeToMessages(
  conversationId: string,
  onMessage: (message: MessageRow) => void
): () => void {
  const channel = supabase
    .channel(`messages:${conversationId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        onMessage(payload.new as MessageRow);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

// Realtime typing indicator via Supabase Broadcast
interface TypingChannelEntry {
  channel: RealtimeChannel;
  subscribed: boolean;
  refCount: number;
  listeners: Set<(payload: TypingStatusPayload) => void>;
}

const typingChannels = new Map<string, TypingChannelEntry>();

function getOrCreateTypingChannel(conversationId: string): TypingChannelEntry {
  const existing = typingChannels.get(conversationId);
  if (existing) {
    return existing;
  }

  const listeners = new Set<(payload: TypingStatusPayload) => void>();
  const channel = supabase.channel(`typing:${conversationId}`, {
    config: {
      broadcast: { self: false },
    },
  });

  const entry: TypingChannelEntry = {
    channel,
    subscribed: false,
    refCount: 0,
    listeners,
  };

  channel
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      const typingPayload = payload as TypingStatusPayload;
      entry.listeners.forEach((listener) => listener(typingPayload));
    })
    .subscribe((status) => {
      entry.subscribed = status === "SUBSCRIBED";
    });

  typingChannels.set(conversationId, entry);
  return entry;
}

export async function setTypingStatus(
  conversationId: string,
  userId: string,
  isTyping: boolean
): Promise<void> {
  const entry = getOrCreateTypingChannel(conversationId);
  const payload: TypingStatusPayload = {
    conversationId,
    userId,
    isTyping,
    updatedAt: new Date().toISOString(),
  };

  const result = await entry.channel.send({
    type: "broadcast",
    event: "typing",
    payload,
  });

  if (result !== "ok") {
    console.warn(
      `[Realtime] Typing broadcast returned status "${result}" for conversation "${conversationId}".`
    );
  }
}

export function subscribeToTypingStatus(
  conversationId: string,
  callback: (payload: TypingStatusPayload) => void
): () => void {
  const entry = getOrCreateTypingChannel(conversationId);
  entry.listeners.add(callback);
  entry.refCount += 1;

  return () => {
    entry.listeners.delete(callback);
    entry.refCount = Math.max(0, entry.refCount - 1);

    if (entry.refCount === 0) {
      typingChannels.delete(conversationId);
      void supabase.removeChannel(entry.channel);
    }
  };
}
