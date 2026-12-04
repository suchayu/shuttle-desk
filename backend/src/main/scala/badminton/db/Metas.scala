package badminton.db

import badminton.domain.*
import badminton.importer.PartnerStatus
import doobie.Meta

/** Enums are stored as their case names. */
object Metas:
  given Meta[AgeGroup] = Meta[String].timap(AgeGroup.valueOf)(_.toString)
  given Meta[Discipline] = Meta[String].timap(Discipline.valueOf)(_.toString)
  given Meta[Gender] = Meta[String].timap(Gender.valueOf)(_.toString)
  given Meta[PartnerStatus] = Meta[String].timap(PartnerStatus.valueOf)(_.toString)
