import { describe, it, TestContext } from 'node:test'
import assert from 'node:assert'
import Fastify from 'fastify'
import authorization from '../../src/plugins/app/authorization.js'

async function buildApp (t: TestContext, roles: string[]) {
  const app = Fastify()
  t.after(() => app.close())

  await app.register(authorization)

  // Stand-in for the session plugin: authorization only reads session.user.roles
  app.addHook('onRequest', async (request) => {
    (request as unknown as { session: unknown }).session = { user: { roles } }
  })

  let handlerCalls = 0
  app.get('/admin', { preHandler: (request, reply) => request.isAdmin(reply) }, async () => {
    handlerCalls++
    return { ok: true }
  })
  app.get('/moderator', { preHandler: (request, reply) => request.isModerator(reply) }, async () => {
    handlerCalls++
    return { ok: true }
  })

  await app.ready()
  return { app, handlerCalls: () => handlerCalls }
}

describe('authorization plugin', () => {
  it('should allow an admin on admin and moderator routes', async (t) => {
    const { app } = await buildApp(t, ['basic', 'moderator', 'admin'])

    for (const url of ['/admin', '/moderator']) {
      const res = await app.inject({ url })
      assert.strictEqual(res.statusCode, 200, url)
    }
  })

  it('should allow a moderator on the moderator route only', async (t) => {
    const { app } = await buildApp(t, ['basic', 'moderator'])

    assert.strictEqual((await app.inject({ url: '/moderator' })).statusCode, 200)
    assert.strictEqual((await app.inject({ url: '/admin' })).statusCode, 403)
  })

  it('should return 403 for a user without the role', async (t) => {
    const { app } = await buildApp(t, ['basic'])

    for (const url of ['/admin', '/moderator']) {
      const res = await app.inject({ url })
      assert.strictEqual(res.statusCode, 403, url)
      assert.match(res.payload, /not authorized/)
    }
  })

  it('should not run the route handler when access is denied', async (t) => {
    const { app, handlerCalls } = await buildApp(t, [])

    const res = await app.inject({ url: '/admin' })

    assert.strictEqual(res.statusCode, 403)
    assert.strictEqual(handlerCalls(), 0)
  })

  it('should deny access when the user has no roles at all', async (t) => {
    const { app } = await buildApp(t, [])

    assert.strictEqual((await app.inject({ url: '/moderator' })).statusCode, 403)
  })
})
