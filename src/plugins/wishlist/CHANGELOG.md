# Changelog: Wishlist

## [1.3.2] - 2026-12-06

### Fixed
- Prices keep their currency when you travel. Before, a price kept in your own currency could show in yen or dollars after your phone's time zone changed.
- When Zelfred doesn't know your currency yet, the first guess is kept, so a price you add abroad stays in your currency.
- `currency usd`, and the currency on the page, are remembered by Zelfred for your other apps.

### Data
- Every item with a price now stores its currency. Items kept before with no currency are given the one they show today, once, on upgrade.
- New state key `guessedCurrency`: the first currency guessed from the time zone.

## [1.3.1] - 2026-11-25

### Changed
- Messages name the app's new address, app.zelfred.com. The old one, app.whatodo.today, still leads there.

## [1.3.0] - 2026-11-23

### Added
- Marking a thing bought on the page puts a ✅ on its WhatsApp message; taking it back puts the 👍 there again. A message that brought several things gets the ✅ once all of them are bought.

### Changed
- A 👍 on a thing means bought, like a ✅. It is no longer kept as a mark.

## [1.2.0] - 2026-11-22

### Added
- A reaction other than ✅ on a thing is kept as its mark (❤️, ⭐, 🔥, anything), shown before its name in `list` and on the page, where things can be grouped by it. Only the reaction of the person who added Wishlist counts. Taking the reaction away clears the mark; a ✅ put over it keeps it.

## [1.1.0] - 2026-11-22

### Added
- Read a thing's link again: reply `read again` to it on WhatsApp (also `refresh`, `check price`), or use the button on the page. The page's name, picture and price replace what was read before; a price the person typed stays.

## [1.0.0] - 2026-11-22

### Added
- First release, unlisted. Send a link to something you want, or type it with its price, and it is kept on a list with its name, picture and price. `list` shows what is left to buy and what it adds up to; ✅ on a thing marks it bought.
- Several lists: `new list diwali` starts one in the same chat, `new group diwali` gives one a WhatsApp group of its own, and a group the person already had can hold a list too. A list's name before a link puts it there; a link on its own goes to the list used last in that chat.
- Replies to a thing set its price, labels, name or note, move it or delete it.
- Sharing: `share` gives a link to a page anyone can open, with the list and its prices and nothing about who made it. `stop sharing` closes the link for good.
- A page on app.whatodo.today: every list with its pictures and totals, adding by link or by words, editing, moving, sharing.
