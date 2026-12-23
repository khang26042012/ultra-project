import { NextRequest, NextResponse } from 'next/server';
import { queryD1 } from '@/lib/d1';
import type { Message } from '@/types/chat';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const conversationId = String(body?.conversationId ?? body?.conversation_id ?? '');
    const msg = (body?.message ?? body) as Partial<Message> & {
      image_url?: string;
    };

    const id = msg?.id ? String(msg.id) : '';
    const role = msg?.role ? String(msg.role) : '';

    if (!id || !conversationId || !role) {
      return NextResponse.json(
        { error: 'Missing message id, conversationId, or role' },
        { status: 400 }
      );
    }

    const content = msg.content ?? '';
    const imageUrl = msg.imageUrl || msg.annotatedImageUrl || msg.image_url || null;
    const thought = msg.thought || null;
    const sourcesJson = msg.sources
      ? typeof msg.sources === 'string'
        ? msg.sources
        : JSON.stringify(msg.sources)
      : null;
    const timestamp = msg.timestamp || '';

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
      [id, conversationId, role, content, imageUrl, thought, sourcesJson, timestamp]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[API /api/db/messages POST] Error:', err);
    return NextResponse.json(
      { error: (err as Error)?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
