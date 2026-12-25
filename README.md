# REST Studio

Put on a museum show, open the doors, and find out what happens when too many people turn up. The show is real art from The Met. The crowd is thousands of real requests to a real server.

![Little round people lining up at a ticket desk as more and more arrive, then a rope goes up](docs/images/queue.webp)

**Try it:** download [door/index.html](door/index.html) and open it. It's one file and it works offline.

## Mind the queue

Every visitor's ticket gets checked at one desk. Slide the crowd up and the wait hardly moves, hardly moves, then shoots up. That isn't only a cartoon: the same thing was measured on this repo's own ticket check, which can do about 540 a second.

| How busy | Unluckiest 1 in 100, anyone can join | Unluckiest 1 in 100, line roped off at 20 | Turned away by the rope |
| -------: | -----------------------------------: | ----------------------------------------: | ----------------------: |
|      50% |                                13 ms |                                     11 ms |                      0% |
|      80% |                                45 ms |                                     31 ms |                      0% |
|      97% |                                52 ms |                                     44 ms |                      1% |
|     120% |                                1.2 s |                                     47 ms |                     10% |
|     150% |                                3.8 s |                                     51 ms |                     28% |

Past 100%, the line never stops growing, so those two numbers only depend on how long you leave it. A rope turns some people away and keeps it quick for everyone else.

The easy way of testing misses all this. Four fake visitors who wait politely for each answer said the unluckiest wait was **10 ms**. A crowd at the same level, who kept turning up whether or not it was ready, got **1.2 seconds**.

## Put on a show

The rest is an editor for a museum show. Pick from 64 things in The Met's open collection, put them in order, write the cards, and open the doors. Visitors can book a free timed ticket and use it at the desk.

![A gallery wall with two framed vases](docs/images/show.webp)

It's a React and TypeScript page on a small Node server, with SQLite underneath, and it takes care of the things that go wrong in real ones:

- **Two people editing at once.** The second one to save is told, and keeps their work.
- **Clicking twice.** The same booking or the same opening only ever happens once.
- **The last few places.** A hundred people going for forty places get exactly forty.
- **Guessing ticket codes.** Five tries, then one every ten seconds. Codes are kept scrambled, so a stolen list is no use.
- **Changing your mind.** Every version that's been on show is kept, and any of them can come back.

There's also an older notes service at `/legacy/`, in Python, for trying out the same ideas one request at a time.

## Run it

Node 24 and Python 3.13. No account, no key, no internet.

```sh
npm ci
npm run build
npm start
```

Then open <http://127.0.0.1:8911>.

<details>
<summary>Good to know</summary>

- Measured on a small computer with two processors, where the crowd and the desk share. Another computer gives other numbers and the same shape. Each figure is the middle one of three goes of eight seconds.
- Each wait is counted from when a request was due, not when it was sent, so the tester being late can't hide anything.
- Checking a code is slow on purpose (scrypt). That's what makes the desk the bottleneck.
- Tries are counted by address. Somebody with a thousand computers gets a thousand lots of tries, and that's what the rope is for.
- It only answers to your own computer. There are no accounts, so don't put it on the internet as it is.

More detail: [how it works](docs/ARCHITECTURE.md), [running it](docs/RUNBOOK.md), [everything the server can do](docs/openapi.json), [where the art came from](docs/PROVENANCE.md), [the notes service](docs/LEGACY.md).

</details>

## Checking it

```sh
npm test
python -m unittest discover -s tests
```

- The queue on the page has to match two old formulas for how long lines get, one from 1917 and one from the 1930s.
- Wrong codes and made-up visits have to get exactly the same answer, so nobody can tell which visits exist.
- A Python script that shares no code with the server checks all 64 photos and records against what the museum sent.
- A real browser books a ticket, uses it, and tries to use it again.

## Licences

Code: [MIT](LICENSE). Art and records: The Metropolitan Museum of Art, Open Access (CC0). Fonts: Dela Gothic One and Zen Kaku Gothic New, OFL.
