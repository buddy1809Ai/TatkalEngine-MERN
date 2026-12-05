# Portfolio Screenshot Checklist (TatkalEngine)

Capture genuine screenshots from the live running application (`http://localhost:5173/`)—never use mockups, edited renders, or artificial poster placeholders. Store final portfolio captures under `docs/screenshots/` (create that folder locally when ready) at `1440×900` desktop width cleanly signed in unless otherwise noted.

| # | Screen | Hash Route / Navigation Path | Required Live State to Capture | Target Filename |
|---|---|---|---|---|
| 1 | **Railway Homepage** | `#trains` | Hero banner (`hero-train.jpg`), 20-station searchable From/To autocomplete, quick route pills, left coach/availability filters sidebar, train cards, and right Tatkal info panel clearly visible cleanly | `01-railway-home.png` |
| 2 | **Railway Train Results** | `#trains` (searched `Mumbai` -> `Delhi`) | Filtered Rajdhani/Express cards showing live availability counts and coach tiers | `02-railway-results.png` |
| 3 | **Berth Selection** | `#trains` -> Select train -> Coach tab (`3A` / `2A`) | Interactive coach/berth layout grid showing `AVAILABLE` vs `BOOKED` berths and selected berth highlighted | `03-berth-selection.png` |
| 4 | **FIFO Waiting Room** | `#trains` -> Select rush-mode drop -> Join Queue | Waiting Room queue token number, position/ahead indicator, batch size, and live Socket status before/at admission | `04-fifo-waiting-room.png` |
| 5 | **Railway Digital Ticket** | Confirm booking on `#trains` (Demo payment) | Printable Digital PNR Pass (`TE-...`), `CNF` status badge, passenger summary, and QR code | `05-railway-digital-ticket.png` |
| 6 | **Movie Discovery** | `#movies` | Purple hero + popcorn/tickets visual, featured movie card, language/genre/tab bar, and real TMDB movie posters loaded cleanly | `06-movies-discovery.png` |
| 7 | **Movie Details & Showtimes** | `#movies/<slug>` | Full movie banner/poster, synopsis, genres, trailer button, city (`Nagpur`), date pills, and PVR/INOX/Cinepolis/MovieMax showtimes | `07-movie-details-showtimes.png` |
| 8 | **Movie Seat Selection** | `#movies/shows/<showId>/seats` | Curved screen indicator, `PREMIUM` vs `STANDARD` rows (`A–H`), selected seat(s) highlighted with subtotal + convenience fee summary | `08-movie-seat-selection.png` |
| 9 | **Movie Digital Ticket** | `#movies/ticket/<TE-MV-...>` | Confirmed movie pass showing exact movie poster, multiplex hall, showtime, seat codes, `SIMULATED_DEMO` status, and QR image | `09-movie-digital-ticket.png` |
| 10 | **My Bookings** | `#bookings` | Both **Train Bookings** and **Movie Bookings** tabs populated cleanly with status badges (`CNF` / `Confirmed` / `Cancelled`) | `10-my-bookings.png` |
| 11 | **Testing Page** | `#lab` (navbar tab: `Testing`) | System Health readiness cards (`Express`, `MongoDB`, `Socket.io`, `TMDB`) and concurrent test controls visible | `11-testing-page.png` |
| 12 | **Concurrency Demonstration** | `#lab` after running **Naive vs Safe** & **Concurrency Storm** | Naive `25/25` double winners vs Safe `1` winner + `409` conflicts, latency metrics/bars, `P50`/`P95`/`P99`, and telemetry table | `12-concurrency-demo.png` |

> **Pre-Capture Cleanup Tip:** After finishing any test bookings or concurrency runs for screenshots, cancel test bookings in **My Bookings** and click **Reset Sandbox** on the **Testing Page** (`#lab`, navbar tab **Testing**) so database inventory stays clean.
