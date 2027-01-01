-- Copyright (c) 2027 onelpawarai. All rights reserved.

ALTER TABLE `billing` ADD CONSTRAINT `global_customer_id` UNIQUE(`customer_id`);