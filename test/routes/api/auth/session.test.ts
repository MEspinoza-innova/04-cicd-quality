import { describe, it } from 'node:test'
import assert from 'node:assert'
import { build } from '../../../helper.js'

describe('Authentication: session, gate and role enforcement', () => {
  describe('login session cookie', () => {
    it('should set an httpOnly session cookie that expires in 30 minutes', async (t) => {
      const app = await build(t)

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'basic@example.com', password: 'Password123$' }
      })

      const cookie = res.cookies.find((c) => c.name === app.config.COOKIE_NAME)
      assert.ok(cookie)
      assert.strictEqual(cookie.httpOnly, true)
      assert.strictEqual(cookie.maxAge, 1800)
      assert.strictEqual(cookie.path, '/')
    })

    it('should not set a session cookie on failed login', async (t) => {
      const app = await build(t)

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'basic@example.com', password: 'wrong' }
      })

      assert.strictEqual(res.statusCode, 401)
      assert.ok(!res.cookies.some((c) => c.name === app.config.COOKIE_NAME))
    })

    it('should only return { success: true } and never leak user data', async (t) => {
      const app = await build(t)

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'basic@example.com', password: 'Password123$' }
      })

      assert.deepStrictEqual(JSON.parse(res.payload), { success: true })
    })

    it('should return 400 when email or password is missing', async (t) => {
      const app = await build(t)

      for (const payload of [{ email: 'basic@example.com' }, { password: 'Password123$' }, {}]) {
        const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload })
        assert.strictEqual(res.statusCode, 400, JSON.stringify(payload))
      }
    })

    it('should return 400 when email is not a valid email', async (t) => {
      const app = await build(t)

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'not-an-email', password: 'Password123$' }
      })

      assert.strictEqual(res.statusCode, 400)
    })

    it('should not check the password when the email is unknown', async (t) => {
      const app = await build(t)
      const { mock } = t.mock.method(app.passwordManager, 'compare')

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'nobody@example.com', password: 'Password123$' }
      })

      assert.strictEqual(res.statusCode, 401)
      assert.strictEqual(mock.callCount(), 0)
    })

    it('should not look up roles when the password is wrong', async (t) => {
      const app = await build(t)
      const { mock } = t.mock.method(app.usersRepository, 'findUserRolesByEmail')

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'basic@example.com', password: 'wrong' }
      })

      assert.strictEqual(res.statusCode, 401)
      assert.strictEqual(mock.callCount(), 0)
    })
  })

  describe('authentication gate (/api/* requires a session)', () => {
    it('should return 401 for protected routes without a cookie', async (t) => {
      const app = await build(t)

      const requests = [
        { method: 'GET', url: '/api' },
        { method: 'GET', url: '/api/tasks' },
        { method: 'POST', url: '/api/tasks', payload: { name: 'x' } },
        { method: 'DELETE', url: '/api/tasks/1' },
        { method: 'PUT', url: '/api/users/update-password', payload: {} }
      ] as const

      for (const req of requests) {
        const res = await app.inject(req)
        assert.strictEqual(res.statusCode, 401, `${req.method} ${req.url}`)
        assert.deepStrictEqual(JSON.parse(res.payload).message, 'You must be authenticated to access this route.')
      }
    })

    it('should return 401 for a forged or garbage session cookie', async (t) => {
      const app = await build(t)

      for (const value of ['garbage', 'abc.def', 's:forged.signature']) {
        const res = await app.inject({
          url: '/api/tasks',
          cookies: { [app.config.COOKIE_NAME]: value }
        })
        assert.strictEqual(res.statusCode, 401, value)
      }
    })

    it('should accept the cookie issued by login', async (t) => {
      const app = await build(t)

      const res = await app.injectWithLogin('basic@example.com', { url: '/api' })

      assert.strictEqual(res.statusCode, 200)
    })

    it('should keep sessions of different users separate', async (t) => {
      const app = await build(t)

      const basic = await app.injectWithLogin('basic@example.com', { url: '/api' })
      const admin = await app.injectWithLogin('admin@example.com', { url: '/api' })

      assert.match(JSON.parse(basic.payload).message, /^Hello basic!/)
      assert.match(JSON.parse(admin.payload).message, /^Hello admin!/)
    })

    it('should not require a session for the login route', async (t) => {
      const app = await build(t)

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'basic@example.com', password: 'wrong' }
      })

      // 401 from bad credentials, not from the gate
      assert.deepStrictEqual(JSON.parse(res.payload), { message: 'Invalid email or password.' })
    })
  })

  describe('role enforcement on DELETE /api/tasks/:id (admin only)', () => {
    async function createTask (app: Awaited<ReturnType<typeof build>>) {
      const author = await app.usersRepository.findByEmail('basic@example.com')
      const [id] = await app.knex('tasks').insert({
        name: 'auth-test-task',
        author_id: author.id,
        status: 'new'
      })
      return id
    }

    it('should return 403 for basic and moderator users and keep the task', async (t) => {
      const app = await build(t)
      const id = await createTask(app)
      t.after(() => app.knex('tasks').delete().where({ id }))

      for (const email of ['basic@example.com', 'moderator@example.com']) {
        const res = await app.injectWithLogin(email, { method: 'DELETE', url: `/api/tasks/${id}` })
        assert.strictEqual(res.statusCode, 403, email)
      }

      const task = await app.knex('tasks').where({ id }).first()
      assert.ok(task, 'task must not be deleted by an unauthorized user')
    })

    it('should allow an admin to delete the task', async (t) => {
      const app = await build(t)
      const id = await createTask(app)
      t.after(() => app.knex('tasks').delete().where({ id }))

      const res = await app.injectWithLogin('admin@example.com', { method: 'DELETE', url: `/api/tasks/${id}` })

      assert.strictEqual(res.statusCode, 204)
      assert.strictEqual(await app.knex('tasks').where({ id }).first(), undefined)
    })
  })
})
