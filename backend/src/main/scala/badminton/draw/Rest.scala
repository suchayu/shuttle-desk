package badminton.draw

import java.time.Instant

/** Rest time between a player's matches (CLAUDE.md). Pure. */
object Rest:

  /** U13 / U17 (and custom events for under-17s or younger) rest longer. */
  def isJunior(underAge: Option[Int]): Boolean = underAge.exists(_ <= 17)

  /** When a player may be called again.
    *
    * @param lastFinish
    *   when their last played match finished (walkovers and byes do not count); None if they have not played
    * @param restMinutes
    *   rest for the match they are about to play
    * @param adjustment
    *   the admin's "Ready now" / "+10 min" (ready at, set at); it only applies if set after `lastFinish`
    * @return
    *   None when they may play straight away
    */
  def readyAt(
      lastFinish: Option[Instant],
      restMinutes: Int,
      adjustment: Option[(Instant, Instant)]
  ): Option[Instant] =
    val fresh = adjustment.filter((_, setAt) => lastFinish.forall(setAt.isAfter))
    fresh.map(_._1).orElse(lastFinish.map(_.plusSeconds(restMinutes * 60L)))

  def resting(readyAt: Option[Instant], now: Instant): Boolean = readyAt.exists(_.isAfter(now))
