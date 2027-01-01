# Copyright (c) 2027 onelpawarai. All rights reserved.

from .jws_eddsa import register_jws_rfc8037
from .okp_key import OKPKey

__all__ = ["register_jws_rfc8037", "OKPKey"]
