package badminton.draw

enum Side:
  case A, B

/** Who is in a slot: a known entry, nobody ever (a bye), or not decided yet. */
enum Slot:
  case Filled(entryId: Long)
  case Empty
  case Unknown

/** What the progression engine needs to know about a stored match. */
final case class MatchState(
    code: String,
    round: Int,
    position: Int,
    sourceA: Option[String],
    sourceB: Option[String],
    sideA: Option[Long],
    sideB: Option[Long],
    manualA: Boolean,
    manualB: Boolean,
    winner: Option[Side]
)

final case class Resolved(code: String, a: Slot, b: Slot, winner: Slot, loser: Slot):
  def isBye: Boolean = (a, b) match
    case (Slot.Filled(_), Slot.Empty) | (Slot.Empty, Slot.Filled(_)) => true
    case _                                                           => false
  def isVoid: Boolean = a == Slot.Empty && b == Slot.Empty
  def playable: Boolean = (a, b) match
    case (Slot.Filled(_), Slot.Filled(_)) => true
    case _                                => false

/** Works out who plays in every match from the round-1 draw and the results so far. Pure. */
object Progression:

  def resolve(matches: List[MatchState]): Map[String, Resolved] =
    val done = scala.collection.mutable.Map.empty[String, Resolved]
    matches.sortBy(m => (m.round, m.code)).foreach { m =>
      def side(source: Option[String], stored: Option[Long], manual: Boolean): Slot =
        if manual || source.isEmpty then stored.fold(Slot.Empty)(Slot.Filled(_))
        else
          val Array(kind, from) = source.get.split(":", 2)
          done.get(from) match
            case Some(r) => if kind == "W" then r.winner else r.loser
            case None    => Slot.Unknown

      val a = side(m.sourceA, m.sideA, m.manualA)
      val b = side(m.sourceB, m.sideB, m.manualB)
      val (w, l) = (a, b) match
        case (Slot.Filled(x), Slot.Filled(y)) =>
          m.winner match
            case Some(Side.A) => (Slot.Filled(x), Slot.Filled(y))
            case Some(Side.B) => (Slot.Filled(y), Slot.Filled(x))
            case None         => (Slot.Unknown, Slot.Unknown)
        case (Slot.Filled(x), Slot.Empty) => (Slot.Filled(x), Slot.Empty)
        case (Slot.Empty, Slot.Filled(y)) => (Slot.Filled(y), Slot.Empty)
        case (Slot.Empty, Slot.Empty)     => (Slot.Empty, Slot.Empty)
        case _                            => (Slot.Unknown, Slot.Unknown)
      done(m.code) = Resolved(m.code, a, b, w, l)
    }
    done.toMap

  def entryOf(s: Slot): Option[Long] = s match
    case Slot.Filled(id) => Some(id)
    case _               => None
