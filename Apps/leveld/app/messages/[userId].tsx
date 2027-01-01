import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import {
  listMessages, markMessagesRead, sendMessage,
} from '../../src/services/social';
import {
  Button, EmptyState, ErrorText, Screen, Subtitle, TextField, Title,
} from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type { Message } from '../../src/types';

// Simple 1-to-1 messaging between accepted friends. Refreshes by polling
// every 5 seconds while open (realtime can replace this later).
export default function Messages() {
  const c = useColors();
  const router = useRouter();
  const { userId, username } = useLocalSearchParams<{ userId: string; username?: string }>();
  const { session } = useAuth();
  const myId = session?.user.id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    if (!myId || !userId) return;
    try {
      setMessages(await listMessages(myId, userId));
      await markMessagesRead(myId, userId);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load messages.');
    } finally { setLoading(false); }
  }, [myId, userId]);

  useEffect(() => {
    load();
    timer.current = setInterval(load, 5000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [load]);

  async function onSend() {
    if (!myId || !userId || draft.trim().length === 0) return;
    setSending(true); setError(null);
    try {
      const sent = await sendMessage(myId, userId, draft);
      setMessages((prev) => [...prev, sent]);
      setDraft('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Message not sent.');
    } finally { setSending(false); }
  }

  return (
    <Screen>
      <Title>@{username ?? 'friend'}</Title>
      <ErrorText message={error} />
      {loading ? <Subtitle>Loading…</Subtitle> : null}
      {!loading && messages.length === 0 ? (
        <EmptyState title="No messages yet"
          body="Say hello. Messages are only between accepted friends." />
      ) : messages.map((m) => {
        const mine = m.sender_id === myId;
        return (
          <View key={m.id} style={{
            alignSelf: mine ? 'flex-end' : 'flex-start',
            maxWidth: '85%', borderWidth: 1, borderRadius: radius.md,
            padding: spacing.sm + 4,
            backgroundColor: mine ? c.accent : c.surface,
            borderColor: mine ? c.accent : c.border,
          }}>
            <Text style={{ color: mine ? c.onAccent : c.text }}>{m.body}</Text>
            <Text style={{ color: mine ? c.onAccent : c.muted, fontSize: 11 }}>
              {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {mine && m.read_at ? ' · read' : ''}
            </Text>
          </View>
        );
      })}
      <TextField label="Message" value={draft} onChangeText={setDraft}
        placeholder="Write a message…" multiline />
      <Button label="Send" onPress={onSend} loading={sending}
        disabled={draft.trim().length === 0} />
      <Button label="Back" variant="ghost" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/social')} />
    </Screen>
  );
}
