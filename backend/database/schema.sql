-- Schema-only baseline; imports no application records.

CREATE TABLE `accountant_expenses` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `expense_ref` varchar(64) NOT NULL,
  `vendor_name` varchar(150) NOT NULL,
  `category` varchar(80) NOT NULL,
  `expense_date` date NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `payment_method` varchar(40) NOT NULL,
  `description` varchar(2000) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `accountant_invoices` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `invoice_number` varchar(64) NOT NULL,
  `client_name` varchar(150) NOT NULL,
  `unit` varchar(120) NOT NULL DEFAULT '',
  `issue_date` date NOT NULL,
  `due_date` date NOT NULL,
  `tax_rate` decimal(5,2) NOT NULL DEFAULT 0.00,
  `subtotal` decimal(12,2) NOT NULL,
  `total_amount` decimal(12,2) NOT NULL,
  `paid_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `currency` char(3) NOT NULL DEFAULT 'KES',
  `notes` varchar(2000) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `accountant_payments` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `invoice_id` bigint(20) UNSIGNED DEFAULT NULL,
  `invoice_number` varchar(64) NOT NULL,
  `reference_number` varchar(100) NOT NULL,
  `guest_name` varchar(150) NOT NULL,
  `unit` varchar(120) NOT NULL DEFAULT '',
  `payment_date` date NOT NULL,
  `method` varchar(40) NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `accountant_payroll` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `employee_id` varchar(64) NOT NULL,
  `employee_name` varchar(150) NOT NULL,
  `department` varchar(100) NOT NULL,
  `pay_period` varchar(24) NOT NULL,
  `pay_date` date NOT NULL,
  `basic_salary` decimal(12,2) NOT NULL,
  `bonus` decimal(12,2) NOT NULL DEFAULT 0.00,
  `deductions` decimal(12,2) NOT NULL DEFAULT 0.00,
  `net_salary` decimal(12,2) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `accountant_settings` (
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `settings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`settings`)),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_inventory` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `item_id` varchar(64) NOT NULL,
  `item_name` varchar(150) NOT NULL,
  `category` varchar(80) NOT NULL,
  `unit` varchar(40) NOT NULL,
  `in_stock` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `reorder_level` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `unit_cost` decimal(12,2) NOT NULL DEFAULT 0.00,
  `supplier` varchar(150) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_notifications` (
  `notification_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `reservation_id` bigint(20) UNSIGNED NOT NULL,
  `notification_type` varchar(48) NOT NULL,
  `title` varchar(120) NOT NULL,
  `message` varchar(255) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `read_at` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_payments` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `reservation_id` bigint(20) UNSIGNED DEFAULT NULL,
  `collected_by` bigint(20) UNSIGNED DEFAULT NULL,
  `payment_ref` varchar(100) NOT NULL,
  `payment_date` date NOT NULL,
  `guest_name` varchar(150) NOT NULL,
  `room_number` varchar(40) NOT NULL,
  `method` varchar(40) NOT NULL,
  `payment_details` varchar(255) NOT NULL DEFAULT '',
  `amount` decimal(12,2) NOT NULL,
  `amount_paid` decimal(12,2) NOT NULL DEFAULT 0.00,
  `status` varchar(24) NOT NULL DEFAULT 'Unpaid',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_refunds` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `refund_ref` varchar(100) NOT NULL,
  `payment_id` bigint(20) UNSIGNED NOT NULL,
  `refund_date` date NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `reason` varchar(255) NOT NULL,
  `method` varchar(40) NOT NULL,
  `status` varchar(24) NOT NULL DEFAULT 'Pending',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_reservation_details` (
  `reservation_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `guest_name` varchar(150) NOT NULL,
  `notes` text DEFAULT NULL,
  `payment_status` varchar(24) NOT NULL DEFAULT 'Unpaid',
  `amount_paid` decimal(12,2) NOT NULL DEFAULT 0.00,
  `guest_email` varchar(255) NOT NULL DEFAULT '',
  `guest_phone` varchar(40) NOT NULL DEFAULT '',
  `guest_count` smallint(5) UNSIGNED NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_room_details` (
  `room_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `floor` varchar(40) NOT NULL DEFAULT '',
  `bed_type` varchar(40) NOT NULL DEFAULT '',
  `capacity` smallint(5) UNSIGNED NOT NULL DEFAULT 1,
  `features` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`features`)),
  `images` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`images`)),
  `maintenance_info` text DEFAULT NULL,
  `maintenance_priority` varchar(16) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_settings` (
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `settings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`settings`)),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `administrator_staff` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `user_id` bigint(20) UNSIGNED DEFAULT NULL,
  `staff_id` varchar(64) NOT NULL,
  `name` varchar(150) NOT NULL,
  `role` varchar(100) NOT NULL,
  `department` varchar(100) NOT NULL,
  `phone` varchar(40) NOT NULL,
  `shift` varchar(24) NOT NULL,
  `status` varchar(24) NOT NULL DEFAULT 'Active',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `guest_hotels` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `hotel_id` int(11) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `guest_preferences` (
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `preferences` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`preferences`)),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `guest_profiles` (
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `date_of_birth` date DEFAULT NULL,
  `address` varchar(255) NOT NULL DEFAULT '',
  `language` varchar(40) NOT NULL DEFAULT 'English',
  `room_preference` varchar(80) NOT NULL DEFAULT 'No preference',
  `emergency_contact` varchar(150) NOT NULL DEFAULT '',
  `profile_photo` mediumtext DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `guest_service_requests` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `reservation_id` bigint(20) UNSIGNED NOT NULL,
  `service_type` varchar(60) NOT NULL,
  `room_number` varchar(40) NOT NULL,
  `preferred_time` time DEFAULT NULL,
  `priority` varchar(16) NOT NULL DEFAULT 'Normal',
  `details` varchar(2000) NOT NULL DEFAULT '',
  `status` varchar(24) NOT NULL DEFAULT 'Pending',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `hotels` (
  `hotel_id` int(11) NOT NULL,
  `hotel_name` varchar(100) NOT NULL,
  `location` varchar(255) DEFAULT NULL,
  `website` varchar(255) NOT NULL,
  `business_email` varchar(255) NOT NULL,
  `hotel_phone_number` varchar(32) NOT NULL,
  `number_of_floors` smallint(5) UNSIGNED NOT NULL DEFAULT 5,
  `logo` mediumtext NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `hotel_registrations` (
  `registration_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_name` varchar(100) NOT NULL,
  `location` varchar(255) NOT NULL,
  `website` varchar(255) NOT NULL,
  `business_email` varchar(255) NOT NULL,
  `hotel_phone_number` varchar(32) NOT NULL,
  `logo` mediumtext NOT NULL,
  `plan_code` varchar(24) NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `payment_method` varchar(16) NOT NULL DEFAULT 'mpesa',
  `mpesa_phone_number` varchar(16) DEFAULT NULL,
  `cash_reference` varchar(100) DEFAULT NULL,
  `merchant_request_id` varchar(100) DEFAULT NULL,
  `checkout_request_id` varchar(100) DEFAULT NULL,
  `mpesa_receipt_number` varchar(32) DEFAULT NULL,
  `status` varchar(32) NOT NULL DEFAULT 'payment_pending',
  `result_description` varchar(255) NOT NULL DEFAULT '',
  `hotel_id` bigint(20) UNSIGNED DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `completed_at` datetime DEFAULT NULL,
  `approved_by` bigint(20) UNSIGNED DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `hotel_subscriptions` (
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `plan_code` varchar(24) NOT NULL,
  `status` varchar(20) NOT NULL,
  `trial_ends_at` datetime DEFAULT NULL,
  `period_ends_at` datetime DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `manager_announcements` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `manager_user_id` bigint(20) UNSIGNED NOT NULL,
  `audience` varchar(100) NOT NULL DEFAULT 'All staff',
  `message` varchar(1000) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `manager_reports` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `manager_user_id` bigint(20) UNSIGNED NOT NULL,
  `report_type` varchar(80) NOT NULL,
  `department` varchar(100) NOT NULL DEFAULT 'All departments',
  `report_period` varchar(24) NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `prepared_by` varchar(150) NOT NULL,
  `notes` varchar(2000) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `manager_reservation_contacts` (
  `reservation_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `guest_email` varchar(255) NOT NULL DEFAULT '',
  `guest_phone` varchar(40) NOT NULL DEFAULT '',
  `guest_count` smallint(5) UNSIGNED NOT NULL DEFAULT 1,
  `special_requests` varchar(2000) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `manager_settings` (
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `settings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`settings`)),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `hotel_id` bigint(20) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `manager_staff_details` (
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `staff_id` varchar(64) NOT NULL,
  `assigned_area` varchar(150) NOT NULL DEFAULT '',
  `reporting_line` varchar(150) NOT NULL DEFAULT '',
  `skills` text NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `manager_tasks` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `assigned_by` bigint(20) UNSIGNED NOT NULL,
  `staff_id` varchar(64) NOT NULL,
  `task_type` varchar(80) NOT NULL,
  `task_area` varchar(120) NOT NULL,
  `priority` varchar(16) NOT NULL DEFAULT 'Normal',
  `due_date` date NOT NULL,
  `due_time` time NOT NULL,
  `instructions` varchar(2000) NOT NULL DEFAULT '',
  `status` varchar(24) NOT NULL DEFAULT 'Pending',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `assigned_user_id` bigint(20) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `notifications` (
  `notification_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `recipient_user_id` bigint(20) UNSIGNED NOT NULL,
  `actor_user_id` bigint(20) UNSIGNED DEFAULT NULL,
  `event_type` varchar(64) NOT NULL,
  `title` varchar(120) NOT NULL,
  `message` varchar(500) NOT NULL,
  `target_url` varchar(255) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `read_at` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `password_resets` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `token_hash` varchar(64) NOT NULL,
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `payments` (
  `payment_id` bigint(20) UNSIGNED NOT NULL,
  `reservation_id` bigint(20) UNSIGNED DEFAULT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `user_id` bigint(20) UNSIGNED DEFAULT NULL,
  `payment_type` varchar(24) NOT NULL DEFAULT 'reservation',
  `subscription_payment_id` bigint(20) UNSIGNED DEFAULT NULL,
  `amount` decimal(12,2) NOT NULL,
  `refunded_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `currency` char(3) NOT NULL DEFAULT 'KES',
  `payment_method` varchar(50) NOT NULL DEFAULT 'other',
  `payment_status` varchar(24) NOT NULL DEFAULT 'pending',
  `transaction_reference` varchar(191) DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `reservations` (
  `reservation_id` int(11) NOT NULL,
  `hotel_id` int(11) NOT NULL DEFAULT 1,
  `user_id` int(11) NOT NULL,
  `room_id` int(11) NOT NULL,
  `check_in_date` date NOT NULL,
  `check_out_date` date NOT NULL,
  `total_price` int(11) NOT NULL,
  `reservation_status` enum('pending','confirmed','checked_in','checked_out','cancelled') NOT NULL DEFAULT 'pending',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `rooms` (
  `room_id` int(11) NOT NULL,
  `hotel_id` int(11) NOT NULL DEFAULT 1,
  `room_number` varchar(20) NOT NULL,
  `room_type` varchar(200) NOT NULL,
  `price_per_night` decimal(10,2) NOT NULL,
  `status` enum('available','occupied','maintainance') DEFAULT 'available',
  `description` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `staff_attendance` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `work_date` date NOT NULL,
  `shift` varchar(24) NOT NULL DEFAULT 'Morning',
  `clock_in` time DEFAULT NULL,
  `clock_out` time DEFAULT NULL,
  `break_start` time DEFAULT NULL,
  `break_end` time DEFAULT NULL,
  `attendance_status` varchar(24) NOT NULL DEFAULT 'Present',
  `notes` varchar(1000) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `staff_profiles` (
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `job_title` varchar(100) NOT NULL DEFAULT '',
  `date_of_birth` date DEFAULT NULL,
  `gender` varchar(40) NOT NULL DEFAULT '',
  `national_id` varchar(80) NOT NULL DEFAULT '',
  `hire_date` date DEFAULT NULL,
  `home_address` varchar(255) NOT NULL DEFAULT '',
  `emergency_name` varchar(150) NOT NULL DEFAULT '',
  `emergency_relationship` varchar(60) NOT NULL DEFAULT '',
  `emergency_phone` varchar(40) NOT NULL DEFAULT '',
  `preferred_contact` varchar(40) NOT NULL DEFAULT 'Phone call',
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `hotel_id` bigint(20) UNSIGNED DEFAULT NULL,
  `employee_code` varchar(32) DEFAULT NULL,
  `department` varchar(100) NOT NULL DEFAULT 'Hotel Operations',
  `shift_pattern` varchar(32) NOT NULL DEFAULT 'Rotating',
  `status` varchar(24) NOT NULL DEFAULT 'Active',
  `assigned_area` varchar(120) NOT NULL DEFAULT '',
  `reporting_line` varchar(150) NOT NULL DEFAULT '',
  `skills` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `staff_schedule_requests` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `requested_date` date NOT NULL,
  `request_type` varchar(40) NOT NULL,
  `preferred_shift` varchar(24) NOT NULL DEFAULT '',
  `reason` varchar(1000) NOT NULL DEFAULT '',
  `status` varchar(24) NOT NULL DEFAULT 'Pending',
  `reviewed_by` bigint(20) UNSIGNED DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `leave_start_date` date DEFAULT NULL,
  `leave_end_date` date DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `staff_settings` (
  `user_id` bigint(20) UNSIGNED NOT NULL,
  `settings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`settings`)),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `staff_tasks` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `assigned_user_id` bigint(20) UNSIGNED NOT NULL,
  `assigned_by` bigint(20) UNSIGNED NOT NULL,
  `task_title` varchar(180) NOT NULL,
  `task_category` varchar(80) NOT NULL,
  `department` varchar(80) NOT NULL,
  `task_area` varchar(120) NOT NULL,
  `priority` varchar(16) NOT NULL DEFAULT 'Medium',
  `due_date` date NOT NULL,
  `due_time` time NOT NULL,
  `task_status` varchar(24) NOT NULL DEFAULT 'Pending',
  `progress` tinyint(3) UNSIGNED NOT NULL DEFAULT 0,
  `task_notes` varchar(2000) NOT NULL DEFAULT '',
  `progress_notes` varchar(2000) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `manager_task_id` bigint(20) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `subscription_payments` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `plan_code` varchar(24) NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `phone_number` varchar(16) DEFAULT NULL,
  `payment_method` varchar(24) NOT NULL DEFAULT 'mpesa',
  `merchant_request_id` varchar(100) DEFAULT NULL,
  `checkout_request_id` varchar(100) DEFAULT NULL,
  `mpesa_receipt_number` varchar(32) DEFAULT NULL,
  `cash_reference` varchar(100) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `result_description` varchar(255) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `completed_at` datetime DEFAULT NULL,
  `approved_by` bigint(20) UNSIGNED DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `super_admin_notifications` (
  `notification_id` bigint(20) UNSIGNED NOT NULL,
  `hotel_id` bigint(20) UNSIGNED NOT NULL,
  `recipient_user_id` bigint(20) UNSIGNED NOT NULL,
  `actor_user_id` bigint(20) UNSIGNED DEFAULT NULL,
  `event_type` varchar(64) NOT NULL,
  `title` varchar(120) NOT NULL,
  `message` varchar(500) NOT NULL,
  `target_url` varchar(255) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `read_at` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE `users` (
  `user_id` int(11) NOT NULL,
  `hotel_id` int(11) DEFAULT NULL,
  `name` varchar(100) NOT NULL,
  `email` varchar(100) NOT NULL,
  `password` varchar(255) NOT NULL,
  `phone` varchar(20) NOT NULL,
  `role` enum('super_admin','admin','manager','receptionist','accountant','staff','guest') NOT NULL DEFAULT 'guest',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `reset_token` varchar(255) DEFAULT NULL,
  `reset_token_expires` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `accountant_expenses`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_accountant_expense_hotel_ref` (`hotel_id`,`expense_ref`),
  ADD KEY `idx_accountant_expense_date` (`hotel_id`,`expense_date`);

ALTER TABLE `accountant_invoices`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_accountant_invoice_hotel_number` (`hotel_id`,`invoice_number`),
  ADD UNIQUE KEY `uq_accountant_invoice_hotel_id` (`hotel_id`,`id`),
  ADD KEY `idx_accountant_invoice_due` (`hotel_id`,`due_date`);

ALTER TABLE `accountant_payments`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_accountant_payment_hotel_reference` (`hotel_id`,`reference_number`),
  ADD KEY `idx_accountant_payment_date` (`hotel_id`,`payment_date`),
  ADD KEY `idx_accountant_payment_invoice` (`hotel_id`,`invoice_id`);

ALTER TABLE `accountant_payroll`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_accountant_payroll_hotel_employee_period` (`hotel_id`,`employee_id`,`pay_period`,`pay_date`),
  ADD KEY `idx_accountant_payroll_date` (`hotel_id`,`pay_date`);

ALTER TABLE `accountant_settings`
  ADD PRIMARY KEY (`hotel_id`,`user_id`);

ALTER TABLE `administrator_inventory`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_admin_inventory_hotel_item` (`hotel_id`,`item_id`),
  ADD KEY `idx_admin_inventory_hotel` (`hotel_id`);

ALTER TABLE `administrator_notifications`
  ADD PRIMARY KEY (`notification_id`),
  ADD UNIQUE KEY `uq_admin_notifications_event` (`hotel_id`,`reservation_id`,`notification_type`),
  ADD KEY `idx_admin_notifications_hotel_created` (`hotel_id`,`created_at`);

ALTER TABLE `administrator_payments`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_admin_payments_hotel_ref` (`hotel_id`,`payment_ref`),
  ADD KEY `idx_admin_payments_hotel_date` (`hotel_id`,`payment_date`),
  ADD KEY `idx_admin_payments_reservation` (`reservation_id`),
  ADD KEY `idx_admin_payments_collector` (`hotel_id`,`collected_by`,`payment_date`);

ALTER TABLE `administrator_refunds`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_admin_refunds_hotel_ref` (`hotel_id`,`refund_ref`),
  ADD KEY `idx_admin_refunds_hotel_date` (`hotel_id`,`refund_date`),
  ADD KEY `fk_admin_refunds_payment` (`payment_id`);

ALTER TABLE `administrator_reservation_details`
  ADD PRIMARY KEY (`reservation_id`),
  ADD KEY `idx_admin_reservation_details_hotel` (`hotel_id`);

ALTER TABLE `administrator_room_details`
  ADD PRIMARY KEY (`room_id`),
  ADD KEY `idx_admin_room_details_hotel` (`hotel_id`);

ALTER TABLE `administrator_settings`
  ADD PRIMARY KEY (`hotel_id`);

ALTER TABLE `administrator_staff`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_admin_staff_hotel_id` (`hotel_id`,`staff_id`),
  ADD UNIQUE KEY `uq_admin_staff_hotel_user` (`hotel_id`,`user_id`),
  ADD KEY `idx_admin_staff_hotel` (`hotel_id`);

ALTER TABLE `guest_hotels`
  ADD PRIMARY KEY (`id`),
  ADD KEY `user_id` (`user_id`),
  ADD KEY `hotel_id` (`hotel_id`);

ALTER TABLE `guest_preferences`
  ADD PRIMARY KEY (`user_id`);

ALTER TABLE `guest_profiles`
  ADD PRIMARY KEY (`user_id`);

ALTER TABLE `guest_service_requests`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_guest_services_user_created` (`user_id`,`created_at`),
  ADD KEY `idx_guest_services_reservation` (`reservation_id`);

ALTER TABLE `hotels`
  ADD PRIMARY KEY (`hotel_id`),
  ADD UNIQUE KEY `hotel_name` (`hotel_name`);

ALTER TABLE `hotel_registrations`
  ADD PRIMARY KEY (`registration_id`),
  ADD UNIQUE KEY `uq_hotel_registration_checkout` (`checkout_request_id`),
  ADD UNIQUE KEY `uq_hotel_registration_receipt` (`mpesa_receipt_number`),
  ADD KEY `idx_hotel_registration_status_created` (`status`,`created_at`);

ALTER TABLE `hotel_subscriptions`
  ADD PRIMARY KEY (`hotel_id`),
  ADD KEY `idx_hotel_subscriptions_expiry` (`status`,`trial_ends_at`,`period_ends_at`);

ALTER TABLE `manager_announcements`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_manager_announcements_hotel_created` (`hotel_id`,`created_at`);

ALTER TABLE `manager_reports`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_manager_reports_hotel_created` (`hotel_id`,`created_at`);

ALTER TABLE `manager_reservation_contacts`
  ADD PRIMARY KEY (`reservation_id`),
  ADD KEY `idx_manager_contacts_hotel` (`hotel_id`);

ALTER TABLE `manager_settings`
  ADD PRIMARY KEY (`user_id`);

ALTER TABLE `manager_staff_details`
  ADD PRIMARY KEY (`hotel_id`,`staff_id`);

ALTER TABLE `manager_tasks`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_manager_tasks_hotel_status` (`hotel_id`,`status`),
  ADD KEY `idx_manager_tasks_hotel_due` (`hotel_id`,`due_date`,`due_time`),
  ADD KEY `idx_manager_tasks_staff` (`hotel_id`,`staff_id`),
  ADD KEY `idx_manager_tasks_assigned_user` (`hotel_id`,`assigned_user_id`);

ALTER TABLE `notifications`
  ADD PRIMARY KEY (`notification_id`),
  ADD KEY `idx_notifications_recipient` (`hotel_id`,`recipient_user_id`,`created_at`),
  ADD KEY `idx_notifications_unread` (`hotel_id`,`recipient_user_id`,`read_at`,`created_at`);

ALTER TABLE `password_resets`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `token_hash` (`token_hash`),
  ADD KEY `user_id` (`user_id`);

ALTER TABLE `payments`
  ADD PRIMARY KEY (`payment_id`),
  ADD UNIQUE KEY `uq_payments_transaction_reference` (`transaction_reference`),
  ADD UNIQUE KEY `uq_payments_subscription_payment_id` (`subscription_payment_id`),
  ADD KEY `idx_payments_hotel_created` (`hotel_id`,`created_at`),
  ADD KEY `idx_payments_status_created` (`payment_status`,`created_at`),
  ADD KEY `idx_payments_reservation` (`reservation_id`),
  ADD KEY `idx_payments_user` (`user_id`);

ALTER TABLE `reservations`
  ADD PRIMARY KEY (`reservation_id`),
  ADD KEY `user_id` (`user_id`),
  ADD KEY `room_id` (`room_id`),
  ADD KEY `fk_reservation_hotel` (`hotel_id`);

ALTER TABLE `rooms`
  ADD PRIMARY KEY (`room_id`),
  ADD UNIQUE KEY `room_number` (`room_number`),
  ADD KEY `hotel_id` (`hotel_id`);

ALTER TABLE `staff_attendance`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_staff_attendance_day` (`hotel_id`,`user_id`,`work_date`),
  ADD KEY `idx_staff_attendance_user_date` (`user_id`,`work_date`);

ALTER TABLE `staff_profiles`
  ADD PRIMARY KEY (`user_id`),
  ADD UNIQUE KEY `uq_staff_profiles_hotel_employee` (`hotel_id`,`employee_code`),
  ADD KEY `idx_staff_profiles_hotel` (`hotel_id`);

ALTER TABLE `staff_schedule_requests`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_staff_schedule_user_date` (`user_id`,`requested_date`),
  ADD KEY `idx_staff_schedule_hotel_status` (`hotel_id`,`status`);

ALTER TABLE `staff_settings`
  ADD PRIMARY KEY (`user_id`);

ALTER TABLE `staff_tasks`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_staff_tasks_manager_task` (`hotel_id`,`manager_task_id`),
  ADD KEY `idx_staff_tasks_user_due` (`hotel_id`,`assigned_user_id`,`due_date`,`due_time`),
  ADD KEY `idx_staff_tasks_status` (`hotel_id`,`task_status`);

ALTER TABLE `subscription_payments`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_subscription_payment_checkout` (`checkout_request_id`),
  ADD KEY `idx_subscription_payments_hotel` (`hotel_id`,`created_at`);

ALTER TABLE `super_admin_notifications`
  ADD PRIMARY KEY (`notification_id`),
  ADD KEY `idx_super_admin_notifications_recipient` (`recipient_user_id`,`created_at`,`notification_id`),
  ADD KEY `idx_super_admin_notifications_unread` (`recipient_user_id`,`read_at`,`created_at`);

ALTER TABLE `users`
  ADD PRIMARY KEY (`user_id`),
  ADD UNIQUE KEY `email` (`email`),
  ADD KEY `fk_user_hotel` (`hotel_id`);

ALTER TABLE `accountant_expenses`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `accountant_invoices`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `accountant_payments`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `accountant_payroll`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `administrator_inventory`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `administrator_notifications`
  MODIFY `notification_id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `administrator_payments`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `administrator_refunds`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `administrator_staff`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `guest_hotels`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `guest_service_requests`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `hotels`
  MODIFY `hotel_id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `hotel_registrations`
  MODIFY `registration_id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `manager_announcements`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `manager_reports`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `manager_tasks`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `notifications`
  MODIFY `notification_id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `password_resets`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `payments`
  MODIFY `payment_id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `reservations`
  MODIFY `reservation_id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `rooms`
  MODIFY `room_id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `staff_attendance`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `staff_schedule_requests`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `staff_tasks`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `subscription_payments`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `super_admin_notifications`
  MODIFY `notification_id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `users`
  MODIFY `user_id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `accountant_payments`
  ADD CONSTRAINT `fk_accountant_payment_invoice` FOREIGN KEY (`hotel_id`,`invoice_id`) REFERENCES `accountant_invoices` (`hotel_id`, `id`);

ALTER TABLE `administrator_refunds`
  ADD CONSTRAINT `fk_admin_refunds_payment` FOREIGN KEY (`payment_id`) REFERENCES `administrator_payments` (`id`) ON DELETE CASCADE;

ALTER TABLE `guest_hotels`
  ADD CONSTRAINT `guest_hotels_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE,
  ADD CONSTRAINT `guest_hotels_ibfk_2` FOREIGN KEY (`hotel_id`) REFERENCES `hotels` (`hotel_id`) ON DELETE CASCADE;

ALTER TABLE `manager_staff_details`
  ADD CONSTRAINT `fk_manager_staff_details_roster` FOREIGN KEY (`hotel_id`,`staff_id`) REFERENCES `administrator_staff` (`hotel_id`, `staff_id`) ON DELETE CASCADE;

ALTER TABLE `password_resets`
  ADD CONSTRAINT `password_resets_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE;

ALTER TABLE `reservations`
  ADD CONSTRAINT `fk_reservation_hotel` FOREIGN KEY (`hotel_id`) REFERENCES `hotels` (`hotel_id`) ON DELETE CASCADE,
  ADD CONSTRAINT `reservations_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE;

ALTER TABLE `users`
  ADD CONSTRAINT `fk_user_hotel` FOREIGN KEY (`hotel_id`) REFERENCES `hotels` (`hotel_id`) ON DELETE CASCADE;
