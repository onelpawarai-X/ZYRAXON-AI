// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Schema } from "effect"

export class ClientError extends Schema.TaggedErrorClass<ClientError>()("ClientError", {
  cause: Schema.Defect(),
}) {}
