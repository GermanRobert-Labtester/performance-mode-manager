// BLOAT-01: TUI readline / ask / palette hotkey input layer.
import readline from 'readline';

export const tuiInputMixin = {
  sanitizeInput(value, { maxLength = 200 } = {}) {
    return String(value ?? '')
      // eslint-disable-next-line no-control-regex -- intentional control-char strip
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .trim()
      .slice(0, maxLength);
  },

  // Owns the line-based readline interface. A persistent 'line' listener
  // queues anything typed (or piped) while no prompt is pending — readline
  // delivers buffered chunks as several line events in one tick, and the old
  // question()-based flow silently dropped all but the first.
  attachRl() {
    this.rlSwapping = false;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    this.attachPaletteHotkey();
    this.rl.on('line', line => {
      if (this.pendingAsk) {
        const resolve = this.pendingAsk;
        this.pendingAsk = null;
        resolve(line);
      } else {
        this.inputQueue.push(line);
      }
    });
    this.rl.on('close', () => {
      if (this.rlSwapping) return; // deliberate teardown for a raw-mode session
      this.stdinExhausted = true;
      if (this.pendingAsk && this.inputQueue.length === 0) {
        const resolve = this.pendingAsk;
        this.pendingAsk = null;
        this.running = false;
        resolve('');
      }
    });
  },

  // Ctrl+K at the menu prompt.
  //
  // readline owns stdin here and treats Ctrl+K as "kill line", so the palette
  // cannot simply read the key itself. Rather than build a second input loop
  // (and fight readline for the bytes — the exact problem monitor-input.js was
  // written to solve), this resolves the *pending prompt* with a sentinel. The
  // keystroke then travels the ordinary path through handleMenuChoice, and the
  // palette opens from menuLoop where no ask() is outstanding.
  attachPaletteHotkey() {
    if (!process.stdin.isTTY) return; // piped input has no keypresses to catch
    this.detachPaletteHotkey();
    this.onPaletteHotkey = (_str, key) => {
      if (!key?.ctrl || key.name !== 'k') return;
      if (!this.atMenuPrompt || !this.pendingAsk) return;
      const resolve = this.pendingAsk;
      this.pendingAsk = null;
      this.paletteRequested = true;
      process.stdout.write('\n');
      // Resolve empty: an empty menu answer is already a harmless no-op, so the
      // flag above is what actually carries the request. A string sentinel would
      // be stripped by sanitizeInput and could collide with real typed input.
      resolve('');
    };
    process.stdin.on('keypress', this.onPaletteHotkey);
  },

  detachPaletteHotkey() {
    if (!this.onPaletteHotkey) return;
    process.stdin.removeListener('keypress', this.onPaletteHotkey);
    this.onPaletteHotkey = null;
  },

  // Tear down line input so a raw-mode screen (theme gallery, monitor) can own
  // stdin, without the close being mistaken for end-of-input.
  detachRlForRawSession() {
    this.rlSwapping = true;
    this.detachPaletteHotkey();
    this.rl.close();
  },

  ask(prompt) {
    this.lastPrompt = prompt;
    process.stdout.write(prompt);
    return new Promise(resolve => {
      const finish = value => resolve(this.sanitizeInput(value));
      if (this.inputQueue.length > 0) {
        process.stdout.write('\n');
        finish(this.inputQueue.shift());
        return;
      }
      if (this.stdinExhausted) {
        this.running = false;
        finish('');
        return;
      }
      this.pendingAsk = finish;
    });
  },

  // The old build printed "Press Enter to continue..." and then immediately
  // redrew the menu, so these screens were never actually readable.
  async pause() {
    await this.ask(`\n${this.theme.dim}Press Enter to continue...${this.theme.reset}`);
  }

};
