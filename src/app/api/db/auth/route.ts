import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { queryD1 } from '@/lib/d1';

export const runtime = 'nodejs';

interface ProfileRow {
  id: string;
  email: string;
  name: string | null;
  password_hash: string | null;
  avatar_url: string | null;
  role: string | null;
  updated_at: string | null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body?.action as string | undefined;

    if (!action) {
      return NextResponse.json({ error: 'Missing action' }, { status: 400 });
    }

    if (action === 'register') {
      const rawEmail = String(body.email || '');
      const cleanEmail = rawEmail.toLowerCase().trim();
      const cleanName = String(body.name || '').trim();
      const cleanPass = String(body.password ?? body.passwordHash ?? '').trim();
      const avatarUrl = body.avatar_url ? String(body.avatar_url) : null;

      if (!cleanEmail || !cleanPass) {
        return NextResponse.json(
          { error: 'Email và mật khẩu là bắt buộc' },
          { status: 400 }
        );
      }

      const existingRows = await queryD1<ProfileRow>(
        'SELECT * FROM profiles WHERE email = ? LIMIT 1',
        [cleanEmail]
      );
      const existingUser = existingRows[0];

      if (existingUser) {
        if (!existingUser.password_hash) {
          const now = new Date().toISOString();
          await queryD1(
            'UPDATE profiles SET name = ?, password_hash = ?, updated_at = ? WHERE id = ?',
            [cleanName || existingUser.name || 'Người dùng', cleanPass, now, existingUser.id]
          );

          return NextResponse.json({
            user: {
              id: existingUser.id,
              name: cleanName || existingUser.name || 'Người dùng',
              email: cleanEmail,
              passwordHash: cleanPass,
              createdAt: existingUser.updated_at || now,
              avatar_url: existingUser.avatar_url || undefined,
            },
            healed: true,
          });
        }

        return NextResponse.json(
          {
            error:
              'Email này đã tồn tại. Vui lòng chuyển sang tab Đăng nhập để vào tài khoản.',
          },
          { status: 409 }
        );
      }

      const newUserId = body.id ? String(body.id) : `user-${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      await queryD1(
        `INSERT INTO profiles (id, email, name, password_hash, avatar_url, role, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET
           name = excluded.name,
           password_hash = excluded.password_hash,
           avatar_url = COALESCE(excluded.avatar_url, profiles.avatar_url),
           updated_at = excluded.updated_at`,
        [newUserId, cleanEmail, cleanName, cleanPass, avatarUrl, 'farmer', now]
      );

      return NextResponse.json({
        user: {
          id: newUserId,
          name: cleanName,
          email: cleanEmail,
          passwordHash: cleanPass,
          createdAt: now,
          avatar_url: avatarUrl || undefined,
        },
      });
    }

    if (action === 'login') {
      const cleanEmail = String(body.email || '').toLowerCase().trim();
      const cleanPass = String(body.password ?? '').trim();

      if (!cleanEmail || !cleanPass) {
        return NextResponse.json(
          { error: 'Email và mật khẩu là bắt buộc' },
          { status: 400 }
        );
      }

      const rows = await queryD1<ProfileRow>(
        'SELECT * FROM profiles WHERE email = ? LIMIT 1',
        [cleanEmail]
      );
      const dbUser = rows[0];

      if (!dbUser) {
        return NextResponse.json(
          { error: 'Email hoặc mật khẩu không chính xác', notFound: true },
          { status: 404 }
        );
      }

      let passwordHash = dbUser.password_hash;
      if (!passwordHash) {
        const now = new Date().toISOString();
        await queryD1(
          'UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?',
          [cleanPass, now, dbUser.id]
        );
        passwordHash = cleanPass;
      }

      if (passwordHash !== cleanPass) {
        return NextResponse.json(
          { error: 'Mật khẩu không chính xác' },
          { status: 401 }
        );
      }

      return NextResponse.json({
        user: {
          id: dbUser.id,
          name: dbUser.name || 'Người dùng',
          email: dbUser.email,
          passwordHash,
          createdAt: dbUser.updated_at || new Date().toISOString(),
          avatar_url: dbUser.avatar_url || undefined,
        },
      });
    }

    if (action === 'upsertProfile') {
      const id = String(body.id || `user-${crypto.randomUUID()}`);
      const cleanEmail = String(body.email || '').toLowerCase().trim();
      const name = String(body.name || '').trim();
      const passwordHash = String(body.passwordHash ?? body.password_hash ?? '').trim();
      const avatarUrl = body.avatar_url ? String(body.avatar_url) : null;
      const role = String(body.role || 'farmer');
      const now = new Date().toISOString();

      if (!cleanEmail) {
        return NextResponse.json({ error: 'Missing email' }, { status: 400 });
      }

      await queryD1(
        `INSERT INTO profiles (id, email, name, password_hash, avatar_url, role, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET
           name = excluded.name,
           password_hash = excluded.password_hash,
           avatar_url = COALESCE(excluded.avatar_url, profiles.avatar_url),
           role = excluded.role,
           updated_at = excluded.updated_at`,
        [id, cleanEmail, name, passwordHash, avatarUrl, role, now]
      );

      return NextResponse.json({ ok: true });
    }

    if (action === 'updatePassword') {
      const id = String(body.id || '');
      const passwordHash = String(body.passwordHash ?? body.password ?? '').trim();
      const name = body.name !== undefined ? String(body.name).trim() : undefined;
      const now = new Date().toISOString();

      if (!id || !passwordHash) {
        return NextResponse.json(
          { error: 'Missing id or password' },
          { status: 400 }
        );
      }

      if (name !== undefined) {
        await queryD1(
          'UPDATE profiles SET name = ?, password_hash = ?, updated_at = ? WHERE id = ?',
          [name, passwordHash, now, id]
        );
      } else {
        await queryD1(
          'UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?',
          [passwordHash, now, id]
        );
      }

      return NextResponse.json({ ok: true });
    }

    if (action === 'updateAvatar') {
      const id = String(body.id || '');
      const avatarUrl = body.avatar_url ? String(body.avatar_url) : null;
      const now = new Date().toISOString();

      if (!id) {
        return NextResponse.json({ error: 'Missing id' }, { status: 400 });
      }

      await queryD1(
        'UPDATE profiles SET avatar_url = ?, updated_at = ? WHERE id = ?',
        [avatarUrl, now, id]
      );

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (err) {
    console.error('[API /api/db/auth] Error:', err);
    return NextResponse.json(
      { error: (err as Error)?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
