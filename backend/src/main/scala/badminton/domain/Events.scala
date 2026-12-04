package badminton.domain

enum AgeGroup(val label: String):
  case Open extends AgeGroup("Open")
  case Senior extends AgeGroup("Senior (40+)")
  case U17 extends AgeGroup("Under 17")
  case U13 extends AgeGroup("Under 13")

  /** Custom events added by the admin (U11, Masters 60+, ...). */
  case Other extends AgeGroup("Other events")

object AgeGroup:
  /** The four groups of the standard events. */
  val standard: List[AgeGroup] = List(Open, Senior, U17, U13)

enum Discipline:
  case Singles, Doubles, Mixed

enum Gender:
  case Male, Female

/** Who may enter by age: at least `minAge` years old and/or younger than `underAge`, on the event's day. */
final case class AgeRule(minAge: Option[Int], underAge: Option[Int]):
  def isOpen: Boolean = minAge.isEmpty && underAge.isEmpty
  def eligible(years: Int): Boolean = minAge.forall(years >= _) && underAge.forall(years < _)

  /** "players must be under 13", "players must be 40 or older", "players must be 50 to 59". */
  def describe: String = (minAge, underAge) match
    case (Some(min), Some(under)) => s"players must be $min to ${under - 1}"
    case (Some(min), None)        => s"players must be $min or older"
    case (None, Some(under))      => s"players must be under $under"
    case (None, None)             => "open to all ages"

object AgeRule:
  val Open: AgeRule = AgeRule(None, None)

  def forGroup(age: AgeGroup): AgeRule = age match
    case AgeGroup.Senior => AgeRule(Some(40), None)
    case AgeGroup.U17    => AgeRule(None, Some(17))
    case AgeGroup.U13    => AgeRule(None, Some(13))
    case _               => Open

/** One of the 20 standard events, before it belongs to a tournament. */
final case class EventDef(
    code: String,
    name: String,
    ageGroup: AgeGroup,
    discipline: Discipline,
    gender: Option[Gender]
):
  def ageRule: AgeRule = AgeRule.forGroup(ageGroup)

  /** Singles events take up to 64 players; doubles and mixed up to 32 teams. */
  def maxEntries: Int = EventCatalog.defaultLimit(discipline)

object EventCatalog:
  import AgeGroup.*
  import Discipline.*
  import Gender.*

  def defaultLimit(d: Discipline): Int = if d == Singles then 64 else 32

  private def group(
      age: AgeGroup,
      prefix: String,
      codes: (String, String, String, String, String)
  ): List[EventDef] =
    val (ms, ws, md, wd, xd) = codes
    val (men, women) = if age == U17 || age == U13 then ("Boys", "Girls") else ("Men's", "Women's")
    List(
      EventDef(ms, s"$prefix $men Singles", age, Singles, Some(Male)),
      EventDef(ws, s"$prefix $women Singles", age, Singles, Some(Female)),
      EventDef(md, s"$prefix $men Doubles", age, Doubles, Some(Male)),
      EventDef(wd, s"$prefix $women Doubles", age, Doubles, Some(Female)),
      EventDef(xd, s"$prefix Mixed Doubles", age, Mixed, None)
    )

  /** The 20 standard events: 4 age groups x 5 disciplines. A new tournament starts with all of them. */
  val all: List[EventDef] =
    group(Open, "Open", ("MS", "WS", "MD", "WD", "XD")) ++
      group(Senior, "Senior", ("SMS", "SWS", "SMD", "SWD", "SXD")) ++
      group(U17, "U17", ("BS17", "GS17", "BD17", "GD17", "XD17")) ++
      group(U13, "U13", ("BS13", "GS13", "BD13", "GD13", "XD13"))

  def byCode(code: String): Option[EventDef] = all.find(_.code == code)
