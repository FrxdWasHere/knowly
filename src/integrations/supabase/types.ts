export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17";
  };
  public: {
    Tables: {
      // 5.1 — hand-added: activity_events (migration knowly-5.1-migration.sql).
      // Regenerating types with `supabase gen types` will reproduce this;
      // until then keep it in sync with the migration by hand.
      activity_events: {
        Row: {
          action_type: string;
          created_at: string;
          deck_snapshot_id: string | null;
          deck_title: string | null;
          duel_id: string | null;
          id: string;
          percentage: number | null;
          result_ref: string | null;
          score: number | null;
          user_id: string;
          xp_earned: number | null;
        };
        Insert: {
          action_type: string;
          created_at?: string;
          deck_snapshot_id?: string | null;
          deck_title?: string | null;
          duel_id?: string | null;
          id?: string;
          percentage?: number | null;
          result_ref?: string | null;
          score?: number | null;
          user_id: string;
          xp_earned?: number | null;
        };
        Update: {
          action_type?: string;
          created_at?: string;
          deck_snapshot_id?: string | null;
          deck_title?: string | null;
          duel_id?: string | null;
          id?: string;
          percentage?: number | null;
          result_ref?: string | null;
          score?: number | null;
          user_id?: string;
          xp_earned?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "activity_events_duel_id_fkey";
            columns: ["duel_id"];
            isOneToOne: false;
            referencedRelation: "duels";
            referencedColumns: ["id"];
          },
        ];
      };
      // 5.2 — hand-added: bulletin_posts (migration knowly-5.2-migration.sql).
      bulletin_posts: {
        Row: {
          author_id: string;
          body: string;
          created_at: string;
          id: string;
          updated_at: string;
        };
        Insert: {
          author_id: string;
          body: string;
          created_at?: string;
          id?: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string;
          body?: string;
          created_at?: string;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // 5.2 — hand-added: chat_messages (migration knowly-5.2-migration.sql).
      // Chat-features columns (migration knowly-chat-features-migration.sql).
      chat_messages: {
        Row: {
          body: string;
          created_at: string;
          id: string;
          sender_id: string;
          thread_id: string;
          reply_to_message_id: string | null;
          edited_at: string | null;
          deleted_for: string[];
          kind: string;
          attachment_url: string | null;
          attachment_meta: Json;
          forwarded_from: Json | null;
          pinned_at: string | null;
          pinned_by: string | null;
        };
        Insert: {
          body: string;
          created_at?: string;
          id?: string;
          sender_id: string;
          thread_id: string;
          reply_to_message_id?: string | null;
          edited_at?: string | null;
          deleted_for?: string[];
          kind?: string;
          attachment_url?: string | null;
          attachment_meta?: Json;
          forwarded_from?: Json | null;
          pinned_at?: string | null;
          pinned_by?: string | null;
        };
        Update: {
          body?: string;
          created_at?: string;
          id?: string;
          sender_id?: string;
          thread_id?: string;
          reply_to_message_id?: string | null;
          edited_at?: string | null;
          deleted_for?: string[];
          kind?: string;
          attachment_url?: string | null;
          attachment_meta?: Json;
          forwarded_from?: Json | null;
          pinned_at?: string | null;
          pinned_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "chat_messages_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "chat_threads";
            referencedColumns: ["id"];
          },
        ];
      };
      // Chat features (migration knowly-chat-features-migration.sql, section C).
      chat_message_reactions: {
        Row: {
          message_id: string;
          user_id: string;
          emoji: string;
          created_at: string;
        };
        Insert: {
          message_id: string;
          user_id: string;
          emoji: string;
          created_at?: string;
        };
        Update: {
          message_id?: string;
          user_id?: string;
          emoji?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_message_reactions_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "chat_messages";
            referencedColumns: ["id"];
          },
        ];
      };
      // Chat features (migration knowly-chat-features-migration.sql, section E).
      chat_reports: {
        Row: {
          id: string;
          reporter_id: string;
          reported_user_id: string | null;
          message_id: string | null;
          thread_id: string | null;
          reason: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          reporter_id: string;
          reported_user_id?: string | null;
          message_id?: string | null;
          thread_id?: string | null;
          reason: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          reporter_id?: string;
          reported_user_id?: string | null;
          message_id?: string | null;
          thread_id?: string | null;
          reason?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_reports_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "chat_messages";
            referencedColumns: ["id"];
          },
        ];
      };
      // Chat features (migration knowly-chat-features-migration.sql, section E).
      push_subscriptions: {
        Row: {
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      // Chat features (migration knowly-chat-features-migration.sql, section C).
      link_previews: {
        Row: {
          url: string;
          title: string | null;
          description: string | null;
          image_url: string | null;
          site_name: string | null;
          fetched_at: string;
        };
        Insert: {
          url: string;
          title?: string | null;
          description?: string | null;
          image_url?: string | null;
          site_name?: string | null;
          fetched_at?: string;
        };
        Update: {
          url?: string;
          title?: string | null;
          description?: string | null;
          image_url?: string | null;
          site_name?: string | null;
          fetched_at?: string;
        };
        Relationships: [];
      };
      // 5.2 — hand-added: chat_thread_members (migration knowly-5.2-migration.sql).
      // Chat-features columns (migration knowly-chat-features-migration.sql).
      chat_thread_members: {
        Row: {
          joined_at: string;
          role: string;
          thread_id: string;
          user_id: string;
          last_read_at: string | null;
          muted: boolean;
        };
        Insert: {
          joined_at?: string;
          role?: string;
          thread_id: string;
          user_id: string;
          last_read_at?: string | null;
          muted?: boolean;
        };
        Update: {
          joined_at?: string;
          role?: string;
          thread_id?: string;
          user_id?: string;
          last_read_at?: string | null;
          muted?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "chat_thread_members_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "chat_threads";
            referencedColumns: ["id"];
          },
        ];
      };
      // 5.2 — hand-added: chat_threads (migration knowly-5.2-migration.sql).
      chat_threads: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          kind: string;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          kind: string;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          kind?: string;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      decks: {
        Row: {
          color: string;
          created_at_ms: number;
          description: string | null;
          favorite: boolean;
          id: string;
          last_studied_at_ms: number | null;
          position: number;
          subject: string;
          tags: string[];
          title: string;
          user_id: string;
        };
        Insert: {
          color?: string;
          created_at_ms: number;
          description?: string | null;
          favorite?: boolean;
          id: string;
          last_studied_at_ms?: number | null;
          position?: number;
          subject?: string;
          tags?: string[];
          title: string;
          user_id: string;
        };
        Update: {
          color?: string;
          created_at_ms?: number;
          description?: string | null;
          favorite?: boolean;
          id?: string;
          last_studied_at_ms?: number | null;
          position?: number;
          subject?: string;
          tags?: string[];
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      // 5.1 — hand-added: duels (migration knowly-5.1-migration.sql).
      duels: {
        Row: {
          challenged_completed_at: string | null;
          challenged_hints_used: number;
          challenged_id: string;
          challenged_score: number | null;
          challenged_time_ms: number | null;
          challenger_completed_at: string | null;
          challenger_hints_used: number;
          challenger_id: string;
          challenger_score: number | null;
          challenger_time_ms: number | null;
          created_at: string;
          deck_snapshot_id: string;
          deck_title: string;
          expires_at: string;
          id: string;
          question_count: number;
          seed: string;
          status: string;
          updated_at: string;
          winner_id: string | null;
        };
        Insert: {
          challenged_completed_at?: string | null;
          challenged_hints_used?: number;
          challenged_id: string;
          challenged_score?: number | null;
          challenged_time_ms?: number | null;
          challenger_completed_at?: string | null;
          challenger_hints_used?: number;
          challenger_id: string;
          challenger_score?: number | null;
          challenger_time_ms?: number | null;
          created_at?: string;
          deck_snapshot_id: string;
          deck_title: string;
          expires_at?: string;
          id?: string;
          question_count: number;
          seed: string;
          status?: string;
          updated_at?: string;
          winner_id?: string | null;
        };
        Update: {
          challenged_completed_at?: string | null;
          challenged_hints_used?: number;
          challenged_id?: string;
          challenged_score?: number | null;
          challenged_time_ms?: number | null;
          challenger_completed_at?: string | null;
          challenger_hints_used?: number;
          challenger_id?: string;
          challenger_score?: number | null;
          challenger_time_ms?: number | null;
          created_at?: string;
          deck_snapshot_id?: string;
          deck_title?: string;
          expires_at?: string;
          id?: string;
          question_count?: number;
          seed?: string;
          status?: string;
          updated_at?: string;
          winner_id?: string | null;
        };
        Relationships: [];
      };
      // 5.1 — hand-added: friendships (migration knowly-5.1-migration.sql).
      friendships: {
        Row: {
          addressee_id: string;
          created_at: string;
          id: string;
          requester_id: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          addressee_id: string;
          created_at?: string;
          id?: string;
          requester_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          addressee_id?: string;
          created_at?: string;
          id?: string;
          requester_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // 5.1 — hand-added: league_entries (migration knowly-5.1-migration.sql).
      league_entries: {
        Row: {
          created_at: string;
          id: string;
          updated_at: string;
          user_id: string;
          week_start: string;
          xp: number;
        };
        Insert: {
          created_at?: string;
          id?: string;
          updated_at?: string;
          user_id: string;
          week_start: string;
          xp?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          updated_at?: string;
          user_id?: string;
          week_start?: string;
          xp?: number;
        };
        Relationships: [];
      };
      // 5.1 — hand-added: live_room_players (migration knowly-5.1-migration.sql).
      live_room_players: {
        Row: {
          answers: Json;
          correct_count: number;
          display_name: string;
          id: string;
          joined_at: string;
          last_seen_at: string;
          left_at: string | null;
          room_id: string;
          score: number;
          user_id: string;
        };
        Insert: {
          answers?: Json;
          correct_count?: number;
          display_name: string;
          id?: string;
          joined_at?: string;
          last_seen_at?: string;
          left_at?: string | null;
          room_id: string;
          score?: number;
          user_id: string;
        };
        Update: {
          answers?: Json;
          correct_count?: number;
          display_name?: string;
          id?: string;
          joined_at?: string;
          last_seen_at?: string;
          left_at?: string | null;
          room_id?: string;
          score?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "live_room_players_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "live_rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      // 5.1 — hand-added: live_rooms (migration knowly-5.1-migration.sql).
      live_rooms: {
        Row: {
          code: string;
          created_at: string;
          current_question_index: number;
          deck_snapshot_id: string;
          deck_title: string;
          finished_at: string | null;
          host_id: string;
          id: string;
          question_count: number;
          seed: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          current_question_index?: number;
          deck_snapshot_id: string;
          deck_title: string;
          finished_at?: string | null;
          host_id: string;
          id?: string;
          question_count: number;
          seed: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          current_question_index?: number;
          deck_snapshot_id?: string;
          deck_title?: string;
          finished_at?: string | null;
          host_id?: string;
          id?: string;
          question_count?: number;
          seed?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          avatar_emoji: string;
          // 5.1 — hand-added columns (migration knowly-5.1-migration.sql).
          // is_verified — verified badges, hand-added.
          avatar_image: string | null;
          // 5.2.1 — hand-added columns (migration knowly-5.2.1-migration.sql):
          // Discord-style profile customization, free for everyone.
          avatar_frame: string | null;
          banner: string | null;
          bio: string | null;
          created_at: string;
          current_streak: number;
          daily_goal: number;
          display_name: string;
          focus_subjects: string[];
          grade_level: string;
          id: string;
          invite_code: string | null;
          is_verified: boolean;
          longest_streak: number;
          nameplate: string | null;
          onboarding_complete: boolean;
          profile_effect: string | null;
          school: string;
          study_reason: string;
          theme_color: string | null;
          total_xp: number;
          updated_at: string;
          username: string | null;
        };
        Insert: {
          avatar_emoji?: string;
          avatar_frame?: string | null;
          avatar_image?: string | null;
          banner?: string | null;
          bio?: string | null;
          created_at?: string;
          current_streak?: number;
          daily_goal?: number;
          display_name?: string;
          focus_subjects?: string[];
          grade_level?: string;
          id: string;
          invite_code?: string | null;
          is_verified?: boolean;
          longest_streak?: number;
          nameplate?: string | null;
          onboarding_complete?: boolean;
          profile_effect?: string | null;
          school?: string;
          study_reason?: string;
          theme_color?: string | null;
          total_xp?: number;
          updated_at?: string;
          username?: string | null;
        };
        Update: {
          avatar_emoji?: string;
          avatar_frame?: string | null;
          avatar_image?: string | null;
          banner?: string | null;
          bio?: string | null;
          created_at?: string;
          current_streak?: number;
          daily_goal?: number;
          display_name?: string;
          focus_subjects?: string[];
          grade_level?: string;
          id?: string;
          invite_code?: string | null;
          is_verified?: boolean;
          longest_streak?: number;
          nameplate?: string | null;
          onboarding_complete?: boolean;
          profile_effect?: string | null;
          school?: string;
          study_reason?: string;
          theme_color?: string | null;
          total_xp?: number;
          updated_at?: string;
          username?: string | null;
        };
        Relationships: [];
      };
      // 5.2 — hand-added: published_decks (migration knowly-5.2-migration.sql).
      published_decks: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          owner_id: string;
          payload: Json;
          question_count: number;
          remixed_from: string | null;
          remix_count: number;
          source_deck_id: string | null;
          subject: string;
          tags: string[];
          title: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description?: string;
          id?: string;
          owner_id: string;
          payload: Json;
          question_count?: number;
          remixed_from?: string | null;
          remix_count?: number;
          source_deck_id?: string | null;
          subject?: string;
          tags?: string[];
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          owner_id?: string;
          payload?: Json;
          question_count?: number;
          remixed_from?: string | null;
          remix_count?: number;
          source_deck_id?: string | null;
          subject?: string;
          tags?: string[];
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      question_state: {
        Row: {
          bookmarked: boolean;
          mastered: boolean;
          note: string | null;
          question_id: string;
          user_id: string;
        };
        Insert: {
          bookmarked?: boolean;
          mastered?: boolean;
          note?: string | null;
          question_id: string;
          user_id: string;
        };
        Update: {
          bookmarked?: boolean;
          mastered?: boolean;
          note?: string | null;
          question_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "question_state_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      questions: {
        Row: {
          answer: string;
          concept: string | null;
          deck_id: string;
          difficulty: string;
          explanation: string | null;
          hint: string | null;
          id: string;
          options: Json | null;
          position: number;
          question: string;
          tags: string[];
          type: string;
          user_id: string;
        };
        Insert: {
          answer: string;
          concept?: string | null;
          deck_id: string;
          difficulty?: string;
          explanation?: string | null;
          hint?: string | null;
          id: string;
          options?: Json | null;
          position?: number;
          question: string;
          tags?: string[];
          type: string;
          user_id: string;
        };
        Update: {
          answer?: string;
          concept?: string | null;
          deck_id?: string;
          difficulty?: string;
          explanation?: string | null;
          hint?: string | null;
          id?: string;
          options?: Json | null;
          position?: number;
          question?: string;
          tags?: string[];
          type?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "questions_deck_id_fkey";
            columns: ["deck_id"];
            isOneToOne: false;
            referencedRelation: "decks";
            referencedColumns: ["id"];
          },
        ];
      };
      quiz_results: {
        Row: {
          created_at_ms: number;
          id: string;
          payload: Json;
          user_id: string;
        };
        Insert: {
          created_at_ms: number;
          id: string;
          payload: Json;
          user_id: string;
        };
        Update: {
          created_at_ms?: number;
          id?: string;
          payload?: Json;
          user_id?: string;
        };
        Relationships: [];
      };
      share_links: {
        Row: {
          allowed_emails: string[];
          created_at: string;
          custom_slug: string | null;
          expires_at: string | null;
          id: string;
          owner_id: string;
          payload: Json;
          resource_id: string;
          resource_type: string;
          share_token: string;
          title: string;
          updated_at: string;
          visibility: string;
        };
        Insert: {
          allowed_emails?: string[];
          created_at?: string;
          custom_slug?: string | null;
          expires_at?: string | null;
          id?: string;
          owner_id: string;
          payload: Json;
          resource_id: string;
          resource_type: string;
          share_token: string;
          title: string;
          updated_at?: string;
          visibility?: string;
        };
        Update: {
          allowed_emails?: string[];
          created_at?: string;
          custom_slug?: string | null;
          expires_at?: string | null;
          id?: string;
          owner_id?: string;
          payload?: Json;
          resource_id?: string;
          resource_type?: string;
          share_token?: string;
          title?: string;
          updated_at?: string;
          visibility?: string;
        };
        Relationships: [];
      };
      sessions: {
        Row: {
          answered: number;
          correct: number;
          date_ms: number;
          deck_titles: string[];
          duration_ms: number;
          id: string;
          mode: string;
          percentage: number;
          skipped: number;
          user_id: string;
          xp_earned: number;
        };
        Insert: {
          answered?: number;
          correct?: number;
          date_ms: number;
          deck_titles?: string[];
          duration_ms?: number;
          id: string;
          mode: string;
          percentage?: number;
          skipped?: number;
          user_id: string;
          xp_earned?: number;
        };
        Update: {
          answered?: number;
          correct?: number;
          date_ms?: number;
          deck_titles?: string[];
          duration_ms?: number;
          id?: string;
          mode?: string;
          percentage?: number;
          skipped?: number;
          user_id?: string;
          xp_earned?: number;
        };
        Relationships: [];
      };
      // 5.1 — hand-added: streak_race_days (migration knowly-5.1-migration.sql).
      streak_race_days: {
        Row: {
          completed: boolean;
          completed_at: string | null;
          day: string;
          id: string;
          race_id: string;
          user_id: string;
        };
        Insert: {
          completed?: boolean;
          completed_at?: string | null;
          day: string;
          id?: string;
          race_id: string;
          user_id: string;
        };
        Update: {
          completed?: boolean;
          completed_at?: string | null;
          day?: string;
          id?: string;
          race_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "streak_race_days_race_id_fkey";
            columns: ["race_id"];
            isOneToOne: false;
            referencedRelation: "streak_races";
            referencedColumns: ["id"];
          },
        ];
      };
      // 5.1 — hand-added: streak_races (migration knowly-5.1-migration.sql).
      streak_races: {
        Row: {
          created_at: string;
          duration_days: number;
          ends_at: string | null;
          id: string;
          player_a_id: string;
          player_b_id: string;
          started_at: string | null;
          status: string;
          updated_at: string;
          winner_id: string | null;
        };
        Insert: {
          created_at?: string;
          duration_days: number;
          ends_at?: string | null;
          id?: string;
          player_a_id: string;
          player_b_id: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          winner_id?: string | null;
        };
        Update: {
          created_at?: string;
          duration_days?: number;
          ends_at?: string | null;
          id?: string;
          player_a_id?: string;
          player_b_id?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          winner_id?: string | null;
        };
        Relationships: [];
      };
      // 5.2 — hand-added: study_room_members (migration knowly-5.2-migration.sql).
      study_room_members: {
        Row: {
          display_name: string;
          joined_at: string;
          last_seen: string;
          room_id: string;
          studying: string;
          user_id: string;
        };
        Insert: {
          display_name?: string;
          joined_at?: string;
          last_seen?: string;
          room_id: string;
          studying?: string;
          user_id: string;
        };
        Update: {
          display_name?: string;
          joined_at?: string;
          last_seen?: string;
          room_id?: string;
          studying?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "study_room_members_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "study_rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      // 5.2 — hand-added: study_rooms (migration knowly-5.2-migration.sql).
      study_rooms: {
        Row: {
          code: string;
          created_at: string;
          focus_minutes: number;
          focus_started_at: string | null;
          host_id: string;
          id: string;
          status: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          focus_minutes?: number;
          focus_started_at?: string | null;
          host_id: string;
          id?: string;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          focus_minutes?: number;
          focus_started_at?: string | null;
          host_id?: string;
          id?: string;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_progress: {
        Row: {
          payload: Json;
          user_id: string;
        };
        Insert: {
          payload?: Json;
          user_id: string;
        };
        Update: {
          payload?: Json;
          user_id?: string;
        };
        Relationships: [];
      };
      user_app_state: {
        Row: {
          payload: Json;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          payload: Json;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          payload?: Json;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_settings: {
        Row: {
          payload: Json;
          templates: Json;
          user_id: string;
        };
        Insert: {
          payload?: Json;
          templates?: Json;
          user_id: string;
        };
        Update: {
          payload?: Json;
          templates?: Json;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      // FOSS audit item 7 — hand-added RPC (migration
      // 20261213180000_delete_my_account.sql). Deletes the caller's
      // auth user and social/sync rows; no arguments, acts on
      // auth.uid() only.
      delete_my_account: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      // 5.2 — hand-added RPC (migration knowly-5.2-migration.sql).
      // Returns the deck's new remix_count.
      increment_remix_count: {
        Args: {
          p_published_id: string;
        };
        Returns: number;
      };
      // 5.1 — hand-added RPCs (migration knowly-5.1-migration.sql).
      join_live_room_by_code: {
        Args: {
          p_code: string;
          p_user_id: string;
          p_display_name: string;
        };
        Returns: {
          id: string;
          code: string;
          host_id: string;
          deck_snapshot_id: string;
          deck_title: string;
          question_count: number;
          seed: string;
          status: string;
          current_question_index: number;
          created_at: string;
        }[];
      };
      lookup_profile_by_invite_code: {
        Args: {
          p_code: string;
        };
        Returns: {
          id: string;
          username: string | null;
          display_name: string;
          avatar_emoji: string;
          avatar_image: string | null;
          total_xp: number;
          current_streak: number;
          longest_streak: number;
          grade_level: string;
          school: string;
        }[];
      };
      lookup_profile_by_username: {
        Args: {
          p_username: string;
        };
        Returns: {
          id: string;
          username: string | null;
          display_name: string;
          avatar_emoji: string;
          avatar_image: string | null;
          total_xp: number;
          current_streak: number;
          longest_streak: number;
          grade_level: string;
          school: string;
        }[];
      };
      // 5.2 — hand-added RPCs (migration knowly-5.2-migration.sql).
      add_group_member: {
        Args: {
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      create_dm_thread: {
        Args: {
          p_friend_id: string;
        };
        Returns: string;
      };
      create_group_thread: {
        Args: {
          p_title: string;
          p_member_ids: string[];
        };
        Returns: string;
      };
      join_study_room_by_code: {
        Args: {
          p_code: string;
          p_user_id: string;
          p_display_name: string;
        };
        Returns: {
          id: string;
          code: string;
          host_id: string;
          title: string;
          focus_minutes: number;
          focus_started_at: string | null;
          status: string;
          created_at: string;
          updated_at: string;
        }[];
      };
      read_shared_resource: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      // 5.2.3 — hand-added RPC (migration knowly-5.2.3-migration.sql §2).
      // Sets (or clears, with null) a group chat's icon; admin-only,
      // enforced server-side. Returns nothing — the caller re-reads
      // the thread.
      set_group_icon: {
        Args: {
          p_thread_id: string;
          p_icon_image: string | null;
        };
        Returns: undefined;
      };
      // Items 67 + 70 — hand-added RPCs (migration
      // knowly-fixes-61-70-migration.sql). Group management: leave /
      // remove / rename / delete, enforced server-side. Latest-message
      // lookup: one row per thread, members only.
      leave_group_thread: {
        Args: {
          p_thread_id: string;
        };
        Returns: undefined;
      };
      remove_group_member: {
        Args: {
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      rename_group_thread: {
        Args: {
          p_thread_id: string;
          p_title: string;
        };
        Returns: undefined;
      };
      delete_group_thread: {
        Args: {
          p_thread_id: string;
        };
        Returns: undefined;
      };
      latest_chat_messages_for_threads: {
        Args: {
          p_thread_ids: string[];
        };
        Returns: {
          id: string;
          thread_id: string;
          sender_id: string;
          body: string;
          created_at: string;
        }[];
      };
      // Chat features, theme B — hand-added RPCs (migration
      // knowly-chat-features-migration-B.sql). edit_message edits one
      // of the caller's own messages; delete_message_for_me hides a
      // message for the caller only; set_message_pin pins/unpins (any
      // member may pin). The two row-returning RPCs return the updated
      // chat_messages row.
      edit_message: {
        Args: {
          p_message_id: string;
          p_body: string;
        };
        Returns: {
          body: string;
          created_at: string;
          id: string;
          sender_id: string;
          thread_id: string;
          reply_to_message_id: string | null;
          edited_at: string | null;
          deleted_for: string[];
          kind: string;
          attachment_url: string | null;
          attachment_meta: Json;
          forwarded_from: Json | null;
          pinned_at: string | null;
          pinned_by: string | null;
        };
      };
      delete_message_for_me: {
        Args: {
          p_message_id: string;
        };
        Returns: undefined;
      };
      set_message_pin: {
        Args: {
          p_message_id: string;
          p_pinned: boolean;
        };
        Returns: {
          body: string;
          created_at: string;
          id: string;
          sender_id: string;
          thread_id: string;
          reply_to_message_id: string | null;
          edited_at: string | null;
          deleted_for: string[];
          kind: string;
          attachment_url: string | null;
          attachment_meta: Json;
          forwarded_from: Json | null;
          pinned_at: string | null;
          pinned_by: string | null;
        };
      };
      // Chat features, theme A — hand-added RPC (migration
      // knowly-chat-features-migration-A.sql). Marks the caller's read
      // position in a thread (sets chat_thread_members.last_read_at).
      mark_thread_read: {
        Args: {
          p_thread_id: string;
        };
        Returns: undefined;
      };
      // Chat features, theme D — hand-added RPC (migration
      // knowly-chat-features-migration-D.sql). Sets the caller's mute
      // flag on a thread (chat_thread_members.muted).
      set_thread_muted: {
        Args: {
          p_thread_id: string;
          p_muted: boolean;
        };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
