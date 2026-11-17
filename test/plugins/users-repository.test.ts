import { describe, it } from 'node:test'
import assert from 'node:assert'
import { build } from '../helper.js'
import { scryptHash } from '../../src/plugins/app/password-manager.js'

describe('users repository (authentication queries)', () => {
  describe('findByEmail', () => {
    it('should return the user with the stored password hash', async (t) => {
      const app = await build(t)

      const user = await app.usersRepository.findByEmail('basic@example.com')

      assert.strictEqual(user.email, 'basic@example.com')
      assert.strictEqual(user.username, 'basic')
      assert.ok(Number.isInteger(user.id))
      // stored as "<salt hex>.<hash hex>", never plain text
      assert.match(user.password, /^[0-9a-f]+\.[0-9a-f]+$/)
      assert.notStrictEqual(user.password, 'Password123$')
    })

    it('should return undefined for an unknown email', async (t) => {
      const app = await build(t)

      const user = await app.usersRepository.findByEmail('nobody@example.com')

      assert.strictEqual(user, undefined)
    })

    it('should work inside a transaction', async (t) => {
      const app = await build(t)

      const user = await app.knex.transaction((trx) =>
        app.usersRepository.findByEmail('admin@example.com', trx)
      )

      assert.strictEqual(user.username, 'admin')
    })
  })

  describe('findUserRolesByEmail', () => {
    const cases: [string, string[]][] = [
      ['basic@example.com', ['basic']],
      ['moderator@example.com', ['basic', 'moderator']],
      ['admin@example.com', ['basic', 'moderator', 'admin']]
    ]

    for (const [email, expected] of cases) {
      it(`should return the role hierarchy for ${email}`, async (t) => {
        const app = await build(t)

        const roles = await app.knex.transaction((trx) =>
          app.usersRepository.findUserRolesByEmail(email, trx)
        )

        assert.deepStrictEqual(roles.map((r) => r.name).sort(), [...expected].sort())
      })
    }

    it('should return no roles for an unknown email', async (t) => {
      const app = await build(t)

      const roles = await app.knex.transaction((trx) =>
        app.usersRepository.findUserRolesByEmail('nobody@example.com', trx)
      )

      assert.deepStrictEqual(roles, [])
    })
  })

  describe('updatePassword', () => {
    it('should replace the stored hash for the given email only', async (t) => {
      const app = await build(t)
      const email = 'repo-test@example.com'
      const [id] = await app.knex('users').insert({
        username: 'repo-test',
        email,
        password: await scryptHash('Password123$')
      })
      t.after(() => app.knex('users').delete().where({ id }))

      const before = await app.usersRepository.findByEmail(email)
      const otherBefore = await app.usersRepository.findByEmail('basic@example.com')

      const newHash = await scryptHash('NewPassword123$')
      const affected = await app.usersRepository.updatePassword(email, newHash)

      assert.strictEqual(affected, 1)
      const after = await app.usersRepository.findByEmail(email)
      assert.strictEqual(after.password, newHash)
      assert.notStrictEqual(after.password, before.password)
      assert.ok(await app.passwordManager.compare('NewPassword123$', after.password))

      const otherAfter = await app.usersRepository.findByEmail('basic@example.com')
      assert.strictEqual(otherAfter.password, otherBefore.password)
    })

    it('should affect no rows for an unknown email', async (t) => {
      const app = await build(t)

      const affected = await app.usersRepository.updatePassword('nobody@example.com', 'x')

      assert.strictEqual(affected, 0)
    })
  })
})
