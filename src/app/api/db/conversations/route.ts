import { NextRequest, NextResponse } from 'next/server';
import { queryD1 } from '@/lib/d1';
import type { Message, SearchSource, TimeGroup } from '@/types/chat';

export const runtime = 'nodejs';

interface ConversationRow {
  id: string;
  user_id: string;
  title: string | null;
  model: string | null;
  is_pinned: number | boolean | null;
  group_name: string | null;
  updated_at: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string | null;
  image_url: string | null;
  thought: string | null;
  sources: string | null;
  timestamp: string | null;
}

function parseSourcesSafely(raw: string | null | undefined): SearchSource[] | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) return raw as SearchSource[];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SearchSource[]) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeTimeGroup(raw: string | null | undefined): TimeGroup {
  if (raw === 'Today' || raw === 'Yesterday' || raw === 'Previous 7 Days') {
    return raw;
  }
  return 'Today';
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');

    if (!userId) {
      return NextResponse.json({ error: 'Missing userId' }, { status: 400 });
    }

    const convRows = await queryD1<ConversationRow>(
      'SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC',
      [userId]
    );

    if (convRows.length === 0) {
      return NextResponse.json({ conversations: [] });
    }

    const convIds = convRows.map((c) => c.id);
    const messagesByConv: Record<string, Message[]> = {};

    // Chunk IN (...) queries to stay well within SQLite/D1 parameter limits
    const CHUNK_SIZE = 80;
    for (let i = 0; i < convIds.length; i += CHUNK_SIZE) {
      const chunk = convIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const msgRows = await queryD1<MessageRow>(
        `SELECT * FROM messages WHERE conversation_id IN (${placeholders}) ORDER BY timestamp ASC`,
        chunk
      );

      for (const m of msgRows) {
        if (!messagesByConv[m.conversation_id]) {
          messagesByConv[m.conversation_id] = [];
        }
        const role = (m.role as Message['role']) || 'user';
        messagesByConv[m.conversation_id].push({
          id: m.id,
          role,
          content: m.content || '',
          imageUrl: role === 'user' ? m.image_url || undefined : undefined,
          annotatedImageUrl: role === 'assistant' ? m.image_url || undefined : undefined,
          thought: m.thought || undefined,
          sources: parseSourcesSafely(m.sources),
          timestamp: m.timestamp || '',
          isStreaming: false,
          isThinking: false,
        });
      }
    }

    const conversations = convRows.map((c) => ({
      id: c.id,
      title: c.title || 'Cuộc trò chuyện mới',
      model: c.model || undefined,
      isPinned: Boolean(c.is_pinned),
      group: normalizeTimeGroup(c.group_name),
      updatedAt: c.updated_at || new Date().toISOString(),
      messages: messagesByConv[c.id] || [],
    }));

    return NextResponse.json({ conversations });
  } catch (err) {
    console.error('[API /api/db/conversations GET] Error:', err);
    return NextResponse.json(
      { error: (err as Error)?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const id = body?.id ? String(body.id) : '';
    const userId = String(body?.userId ?? body?.user_id ?? '');
    const title = body?.title !== undefined ? String(body.title) : 'Cuộc trò chuyện mới';
    const model = body?.model ? String(body.model) : null;
    const isPinned = Boolean(body?.isPinned ?? body?.is_pinned) ? 1 : 0;
    const groupName = String(body?.group ?? body?.group_name ?? 'Today');
    const updatedAt = String(body?.updatedAt ?? body?.updated_at ?? new Date().toISOString());
    const messages = Array.isArray(body?.messages) ? (body.messages as Message[]) : [];

    if (!id || !userId) {
      return NextResponse.json(
        { error: 'Missing conversation id or userId' },
        { status: 400 }
      );
    }

    await queryD1(
      `INSERT INTO conversations (id, user_id, title, model, is_pinned, group_name, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         user_id = excluded.user_id,
         title = excluded.title,
         model = COALESCE(excluded.model, conversations.model),
         is_pinned = excluded.is_pinned,
         group_name = excluded.group_name,
         updated_at = excluded.updated_at`,
      [id, userId, title, model, isPinned, groupName, updatedAt]
    );

    for (const msg of messages) {
      if (!msg?.id || !msg?.role) continue;
      const imageUrl = msg.imageUrl || msg.annotatedImageUrl || null;
      const sourcesJson = msg.sources ? JSON.stringify(msg.sources) : null;
      await queryD1(
        `INSERT INTO messages (id, conversation_id, role, content, image_url, thought, sources, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           role = excluded.role,
           content = excluded.content,
           image_url = excluded.image_url,
           thought = excluded.thought,
           sources = excluded.sources,
           timestamp = excluded.timestamp`,
        [
          msg.id,
          id,
          msg.role,
          msg.content ?? '',
          imageUrl,
          msg.thought || null,
          sourcesJson,
          msg.timestamp || '',
        ]
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[API /api/db/conversations POST] Error:', err);
    return NextResponse.json(
      { error: (err as Error)?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const userId = searchParams.get('userId');

    if (id) {
      await queryD1('DELETE FROM messages WHERE conversation_id = ?', [id]);
      await queryD1('DELETE FROM conversations WHERE id = ?', [id]);
      return NextResponse.json({ ok: true });
    }

    if (userId) {
      await queryD1(
        'DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)',
        [userId]
      );
      await queryD1('DELETE FROM conversations WHERE user_id = ?', [userId]);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { error: 'Missing id or userId query parameter' },
      { status: 400 }
    );
  } catch (err) {
    console.error('[API /api/db/conversations DELETE] Error:', err);
    return NextResponse.json(
      { error: (err as Error)?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
