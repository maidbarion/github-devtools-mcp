import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { Writable } from 'node:stream';
import { AppError } from './errors/app-error.js';
import { createProposalStore } from './services/proposal-store.js';

async function approve() {
  if (!stdin.isTTY || !stdout.isTTY || process.argv.length !== 3) {
    throw new AppError(
      'Run npm run approve -- PROPOSAL_ID or --init in a separate interactive terminal.',
    );
  }

  const store = createProposalStore();
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (hidden) done();
      else stdout.write(chunk, done);
    },
  });
  const terminal = createInterface({
    input: stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  async function passphrase(prompt: string) {
    stdout.write(prompt);
    hidden = true;
    try {
      return await terminal.question('');
    } finally {
      hidden = false;
      stdout.write('\n');
    }
  }

  try {
    if (process.argv[2] === '--init') {
      const secret = await passphrase(
        'Choose a strong approval passphrase (at least 20 characters): ',
      );
      if (
        secret.length < 20 ||
        secret.length > 256 ||
        secret !== (await passphrase('Repeat the passphrase: '))
      ) {
        throw new AppError(
          'Passphrases must match and contain 20 to 256 characters.',
        );
      }
      const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
        privateKeyEncoding: {
          type: 'pkcs8',
          format: 'pem',
          cipher: 'aes-256-cbc',
          passphrase: secret,
        },
        publicKeyEncoding: { type: 'spki', format: 'der' },
      });
      await store.saveSigningKey(privateKey);
      console.log(
        'Set GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY to this public key in your Codex server configuration:',
      );
      console.log(publicKey.toString('base64'));
      return;
    }

    const proposal = await store.read(process.argv[2]);
    // Prevent terminal escapes and invisible formatting from affecting the review.
    const display = JSON.stringify(proposal, null, 2).replace(
      /[\p{Cc}\p{Cf}\u2028\u2029]/gu,
      (character) =>
        character === '\n'
          ? character
          : character
              .split('')
              .map(
                (unit) =>
                  '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0'),
              )
              .join(''),
    );
    console.log('Review the exact proposal. Pull requests are always drafts.');
    console.log(display);
    console.log('Expires at ' + new Date(proposal.expiresAt).toISOString());
    const answer = await terminal.question(
      'Type APPROVE to authorize this proposal once: ',
    );
    if (answer !== 'APPROVE') throw new AppError('Approval cancelled.');
    const encryptedKey = await store.readSigningKey();
    const secret = await passphrase('Approval passphrase: ');
    let privateKey;
    try {
      privateKey = createPrivateKey({ key: encryptedKey, passphrase: secret });
    } catch {
      throw new AppError('Approval key could not be unlocked.');
    }
    await store.approve(proposal, privateKey);
    console.log(
      'Approval recorded. Return to Codex and execute the same proposal ID.',
    );
  } finally {
    terminal.close();
  }
}

approve().catch((error: unknown) => {
  console.error(
    error instanceof AppError ? error.message : 'Local approval failed.',
  );
  process.exitCode = 1;
});
