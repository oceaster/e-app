'use strict';
/*
 * WHICH OF A SERVER'S TWO ADDRESSES THIS APP USES.
 *
 * Owen, 2027-01-01: every server always has its public address, and one on its Tailscale network if it
 * joined one. "When the client and instance are both on that same tailnet, they'll use the tailnet
 * instead of the public domain." Over the internet the app always can; it "will silently attempt to
 * reconnect via tailscale asap".
 *
 * The PUBLIC address (`home`) is what the server is called everywhere: its row, its session, its
 * saved answers. The other is only the road there. It is asked, not guessed: off the tailnet its name
 * does not resolve, and its certificate is checked like any other. The accounts service names it, as
 * the server reported it.
 *
 * A change loads the page again, so it waits for a quiet moment: nobody is using the window and nothing
 * there would be lost. Only a road that stopped answering is left sooner.
 */
const QUIET_MS = 60000, FIRST_MS = 1500;

function tailnetOf(rows, home) {
  return (rows || []).find(row => row.origin === home)?.tailnet || '';
}

/** The public address behind either one. */
function homeOf(rows, origin) {
  return (rows || []).find(row => row.tailnet && row.tailnet === origin)?.origin || origin;
}

/** The road to start on. `answers(origin, ms)` says whether an e-server answers there. */
async function choose(rows, home, answers) {
  const tailnet = tailnetOf(rows, home);
  return tailnet && tailnet !== home && await answers(tailnet, FIRST_MS) ? tailnet : home;
}

/**
 * Keeps looking for the better road while a server is open.
 * @param {{rows:Function, home:Function, road:Function, answers:Function, quiet:Function, safe:Function, take:Function}} options
 *   `quiet()` is whether nobody is using the window; `safe()` whether loading it again loses nothing.
 */
class RoadWatch {
  constructor(options) { Object.assign(this, options); this.busy = false; this.lost = 0; this.timer = null; }

  start() {
    this.stop();
    this.timer = setInterval(() => { void this.look(); }, RoadWatch.every);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); this.timer = null; this.lost = 0; }

  async look() {
    if (this.busy) return '';
    this.busy = true;
    try {
      const home = this.home(), road = this.road();
      if (!home || !road) return '';
      const same = () => this.home() === home && this.road() === road;
      const tailnet = tailnetOf(this.rows(), home);
      if (road === home) {
        if (!tailnet || tailnet === home || !await this.answers(tailnet, 4000)) return '';
        if (!same() || !this.quiet() || !await this.safe() || !same() || !this.quiet()) return '';
        await this.take(tailnet);
        return tailnet;
      }
      if (await this.answers(road, 4000)) { this.lost = 0; return ''; }
      // Once may be a passing hitch.
      if (++this.lost < 2 || !await this.answers(home, 8000) || !same() || !await this.safe() || !same()) return '';
      this.lost = 0;
      await this.take(home);
      return home;
    } catch { return ''; } finally { this.busy = false; }
  }
}

RoadWatch.every = 30000;

module.exports = { tailnetOf, homeOf, choose, RoadWatch, QUIET_MS };
