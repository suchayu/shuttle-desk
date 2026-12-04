package badminton.draw

import java.time.LocalDate

/** How a player's name is announced: the computer voice (optionally with a sound-alike spelling), their
  * recording, or not at all.
  */
enum NameMode:
  case Voice, Recording, None

object NameMode:
  def parse(s: String): Option[NameMode] = s.toLowerCase match
    case "voice"     => Some(Voice)
    case "recording" => Some(Recording)
    case "none"      => Some(NameMode.None)
    case _           => scala.None

  def code(m: NameMode): String = m.toString.toLowerCase

/** One person in a match call. `key` is the player's name key; None for an unregistered partner. */
final case class Speaker(
    key: Option[String],
    name: String,
    club: String,
    mode: NameMode = NameMode.Voice,
    sayAs: String = "",
    hasRecording: Boolean = false
)

/** One part of a spoken call, in order: shown on the screen as `text` and spoken as `say`, or played from the
  * player's recording when `clip` (their name key) is set (`say` is the fallback if it can't play).
  */
final case class Segment(text: String, say: String, clip: Option[String] = scala.None)

/** Pure rules for spoken court calls on the venue screen (CLAUDE.md). */
object Announce:

  val Chimes: List[String] = List("tring", "dingdong", "airport", "none")

  /** Most a recording may be (bytes): about 5 seconds of compressed speech. */
  val MaxRecordingBytes: Int = 200 * 1024

  /** Recordings need a parent or guardian's consent for anyone under this age on the tournament's first day.
    */
  val GuardianUnder: Int = 17

  def isMinor(dob: Option[LocalDate], on: LocalDate): Boolean =
    dob.exists(d => d.plusYears(GuardianUnder.toLong).isAfter(on))

  /** Recordings are deleted once the tournament is over (the day after its last day). */
  def recordingsExpired(endDate: LocalDate, today: LocalDate): Boolean = today.isAfter(endDate)

  /** "Flight A · Round 2" -> "Flight A, Round 2" for the voice. */
  private def spoken(s: String): String = s.replace(" · ", ", ")

  private def nameSegment(p: Speaker): Segment =
    val say = if p.sayAs.trim.nonEmpty then p.sayAs.trim else p.name
    if p.mode == NameMode.Recording && p.hasRecording then Segment(p.name, say, p.key)
    else Segment(p.name, say)

  /** The call for a match sent to a court, e.g. "Court 7. Open Mixed Doubles, Flight A, Round 2. Anil Tran
    * and Megan Usman, versus Chloe Nair and Jason Jensen." If anyone in the match asked not to have their
    * name said, no names are said: "Players, please go to court 7."
    */
  def call(
      court: Int,
      event: String,
      label: String,
      a: List[Speaker],
      b: List[Speaker],
      clubs: Boolean
  ): List[Segment] =
    val head = List(
      Segment(s"Court $court.", s"Court $court."),
      Segment(s"$event · $label", s"$event, ${spoken(label)}.")
    )
    if (a ++ b).exists(_.mode == NameMode.None) || a.isEmpty || b.isEmpty then
      head :+ Segment(s"Players, please go to court $court.", s"Players, please go to court $court.")
    else
      def side(ps: List[Speaker]): List[Segment] =
        val names = ps.zipWithIndex.flatMap { (p, i) =>
          (if i > 0 then List(Segment("and", "and")) else Nil) :+ nameSegment(p)
        }
        val club = ps.map(_.club.trim).filter(_.nonEmpty).distinct.mkString(" / ")
        if clubs && club.nonEmpty then names :+ Segment(club, s", $club") else names
      head ++ side(a) ++ (Segment("versus", ", versus") :: side(b))

  /** Hides names on the screen when a player asked not to be announced. */
  def hideNames(a: List[Speaker], b: List[Speaker]): Boolean = (a ++ b).exists(_.mode == NameMode.None)
