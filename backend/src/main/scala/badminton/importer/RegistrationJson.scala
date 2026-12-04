package badminton.importer

import badminton.domain.Gender
import io.circe.*
import io.circe.generic.semiauto.*

/** How a registration row is stored in the database (registrations.data). */
object RegistrationJson:
  given Encoder[Gender] = Encoder.encodeString.contramap(_.toString)
  given Decoder[Gender] =
    Decoder.decodeString.emap(s => Gender.values.find(_.toString == s).toRight(s"bad gender $s"))
  given Codec[Selection] = deriveCodec
  given Codec[Registration] = deriveCodec
