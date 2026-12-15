// โปรไฟล์ของฉัน: the name/picture rules, and that a login can only ever change its own profile.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const read = (p) => readFile(new URL('../' + p, import.meta.url), 'utf8');
const [api, profile, staff, cloud, admin, adminHtml, posHtml] = await Promise.all([
  read('js/api.js'), read('js/profile.js'), read('supabase/functions/staff-users/index.ts'),
  read('supabase/functions/cloudinary/index.ts'), read('js/admin.js'), read('admin.html'), read('pos.html'),
]);

// ── The rules themselves (run the block from api.js) ──
const block = api.slice(api.indexOf('var PROFILE_RULES = {'), api.indexOf('window.KagaProfileRules = PROFILE_RULES;'));
assert.ok(block.length > 50, 'PROFILE_RULES must be in js/api.js');
const R = vm.runInNewContext(block + '; PROFILE_RULES');
assert.equal(R.name('  พี่ออง  '), 'พี่ออง', 'names are trimmed');
assert.equal(R.name('a   b'), 'a b', 'runs of spaces become one');
assert.equal(R.name(''), null);
assert.equal(R.name('   '), null, 'blank names are refused');
assert.equal(R.name('x'.repeat(30)), 'x'.repeat(30));
assert.equal(R.name('x'.repeat(31)), null, 'over 30 characters is refused');
assert.equal(R.name('😀'.repeat(30)), '😀'.repeat(30), 'emoji count as one character each');
assert.equal(R.count('พี่น้อง'), 4, 'a Thai letter with its marks counts once');
const thai = 'ออง ร้านคางายาคุ สาขาใหญ่ที่สุดในไทย';
assert.ok(R.count(thai) <= 30 && Array.from(thai).length > 30 && R.name(thai) === thai, 'a 30-letter Thai name with marks is allowed');
assert.equal(R.name('ก่'.repeat(31)), null, '31 Thai letters is refused');
assert.equal(R.name('<img src=x onerror=alert(1)>'), 'img src=x onerror=alert(1)', 'tag brackets are dropped');
assert.equal(R.name('a\u0000b\nc'), 'abc', 'control characters are dropped');
assert.ok(R.avatar('https://res.cloudinary.com/dk5f1v2ro/image/upload/v1/avatars/abc/x.jpg'));
for (const bad of ['javascript:alert(1)', 'http://res.cloudinary.com/a/image/upload/x.jpg',
  'https://evil.com/res.cloudinary.com/a/image/upload/x.jpg', 'https://res.cloudinary.com/a/image/upload/x.jpg" onerror="x',
  'https://res.cloudinary.com/a/image/upload/x.jpg)', 'data:image/png;base64,AAAA', ''])
  assert.ok(!R.avatar(bad), 'refused picture URL: ' + bad);

// ── Only the signed-in user's own profile can change ──
const own = api.slice(api.indexOf('saveMyProfile:'), api.indexOf('uploadMyAvatar:'));
assert.ok(own.includes('sb.auth.updateUser({ data:'), 'saveMyProfile writes through updateUser (the signed-in user only)');
assert.ok(!/updateUserById|admin\.|user_id|userId|email:/.test(own), 'saveMyProfile takes no user to change');
assert.ok(!/user_metadata\s*:|updateUserById\([^)]*data/.test(staff), 'staff-users never writes anyone\'s profile');
assert.ok(!/updateUserById\([^)]*(user_metadata|data)/.test(cloud), 'cloudinary never writes anyone\'s profile');
assert.ok(api.includes("invokeCloudinary('avatar', { file: dataUrl })"), 'avatars upload through the avatar action');

// ── Cloudinary: POS staff get only their own avatar actions; nothing in use is deleted ──
assert.ok(cloud.includes('const own = input.action === "avatar" || input.action === "avatar_cleanup";'));
assert.ok(cloud.includes('if (isAdmin !== true && !(own && isPos === true))'), 'non-admins only reach the avatar actions');
assert.ok(cloud.includes('signedUpload(file, "avatars/" + myId)'), 'avatars go to the caller\'s own folder');
assert.ok(cloud.includes('k.id.startsWith(mine)'), 'avatar cleanup only touches the caller\'s own folder');
assert.ok(cloud.includes('.eq("key", "shop")') && cloud.includes('add((u.user_metadata ?? {}).avatar_url)'),
  'shop settings pictures and every profile picture count as in use');
assert.ok(!/photosInUse\(sb\)|removeUnused\(sb,/.test(cloud.slice(cloud.indexOf('Deno.serve'))), 'in-use is read with the service key');

// ── Pages: shown as text, wired on admin and POS ──
assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(profile), 'profile.js builds everything with textContent');
assert.ok(adminHtml.includes('data-profile-chip') && adminHtml.includes('data-profile-open'), 'admin sidebar opens the profile');
assert.ok(posHtml.includes('data-profile-chip'), 'POS top bar shows the profile');
for (const html of [adminHtml, posHtml]) {
  assert.ok(/js\/profile\.js\?v=/.test(html) && /css\/profile\.css\?v=/.test(html), 'profile files load with a ?v= version');
}
assert.ok(admin.includes('KagaProfileRules.name(prof.displayName)'), 'team list re-checks names it shows');

console.log('profile checks passed');
