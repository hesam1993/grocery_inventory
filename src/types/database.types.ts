
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "categories": {
                  Row: {
                    "id": number,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: number,"name": string
                  }
                  Update: {
                    "id"?: number,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"household_invitations": {
                  Row: {
                    "expires_at": string,"house_id": number,"id": string,"redeemed_at": string | null,"revoked_at": string | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "expires_at"?: string,"house_id": number,"id"?: string,"redeemed_at"?: string | null,"revoked_at"?: string | null,"token_hash": string
                  }
                  Update: {
                    "expires_at"?: string,"house_id"?: number,"id"?: string,"redeemed_at"?: string | null,"revoked_at"?: string | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_invitations_house_id_fkey"
      columns: ["house_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"households": {
                  Row: {
                    "id": number,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: number,"name": string
                  }
                  Update: {
                    "id"?: number,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"members": {
                  Row: {
                    "house_id": number,"id": number,"joined_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "house_id": number,"id"?: number,"joined_at"?: string,"role": string,"user_id": string
                  }
                  Update: {
                    "house_id"?: number,"id"?: number,"joined_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "members_house_id_fkey"
      columns: ["house_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "archived_at": string | null,"category_id": number,"house_id": number,"id": number,"min_quantity": number | null,"name": string,"quantity": number,"stock_version": number,"target_quantity": number | null,"unit": string,"unit_locked": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"category_id": number,"house_id": number,"id"?: number,"min_quantity"?: number | null,"name": string,"quantity"?: number,"stock_version"?: number,"target_quantity"?: number | null,"unit": string,"unit_locked"?: boolean
                  }
                  Update: {
                    "archived_at"?: string | null,"category_id"?: number,"house_id"?: number,"id"?: number,"min_quantity"?: number | null,"name"?: string,"quantity"?: number,"stock_version"?: number,"target_quantity"?: number | null,"unit"?: string,"unit_locked"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_house_id_fkey"
      columns: ["house_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_history": {
                  Row: {
                    "actor_name": string | null,"created_at": string,"id": number,"movement_type": string,"new_quantity": number,"old_quantity": number,"product_id": number,"unit": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_name"?: string | null,"created_at"?: string,"id"?: number,"movement_type": string,"new_quantity": number,"old_quantity": number,"product_id": number,"unit": string,"user_id"?: string | null
                  }
                  Update: {
                    "actor_name"?: string | null,"created_at"?: string,"id"?: number,"movement_type"?: string,"new_quantity"?: number,"old_quantity"?: number,"product_id"?: number,"unit"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_history_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_history_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "shopping_list"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_history_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id": string,"name": string
                  }
                  Update: {
                    "id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "shopping_list": {
                  Row: {
                    "category": string,"house_id": number,"id": number,"name": string,"quantity": string | null,"suggested_quantity": string | null,"unit": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "products_house_id_fkey"
      columns: ["house_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "allow_account_email":
{ Args: { "p_email": string,"p_kind": string,"p_reset_hash"?: string }; Returns: boolean
                           },
"approve_signup_session":
{ Args: { "p_session_id": string,"p_user_id": string }; Returns: undefined
                           },
"authorize_reminder_digest":
{ Args: { "p_allowed_recipients"?: (string)[],"p_app_origin": string,"p_attempt_id": string,"p_id": string,"p_now"?: string,"p_sender": string }; Returns: Json
                           },
"change_household_membership":
{ Args: { "p_change": string,"p_membership_id": number }; Returns: string
                           },
"change_product_archive":
{ Args: { "p_count"?: string,"p_expected_unit": string,"p_expected_version": string,"p_household_id": number,"p_operation": string,"p_product_id": number,"p_request_id": string }; Returns: string
                           },
"claim_reminder_digest":
{ Args: { "p_allowed_recipients"?: (string)[],"p_app_origin": string,"p_now"?: string,"p_sender": string }; Returns: Json
                           },
"consume_password_reset":
{ Args: { "p_token_hash": string }; Returns: {
              "email": string,"user_id": string
            }[]
                           },
"create_household":
{ Args: { "p_name": string }; Returns: undefined
                           },
"create_household_invitation":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"token": string
            }[]
                           },
"create_product_with_stock":
{ Args: { "p_category_id": number,"p_household_id": number,"p_minimum"?: string,"p_name": string,"p_opening_quantity": string,"p_replenish": boolean,"p_request_id": string,"p_target"?: string,"p_unit": string }; Returns: number
                           },
"dismiss_pantry_action":
{ Args: { "p_household_id": number,"p_token": string }; Returns: undefined
                           },
"edit_product_with_stock":
{ Args: { "p_category_id": number,"p_expected_unit": string,"p_expected_version": string,"p_household_id": number,"p_minimum"?: string,"p_name": string,"p_product_id": number,"p_quantity": string,"p_replenish": boolean,"p_request_id": string,"p_target"?: string,"p_unit": string }; Returns: number
                           },
"finish_reminder_digest":
{ Args: { "p_acceptance_uncertain"?: boolean,"p_attempt_id": string,"p_id": string,"p_now"?: string,"p_outcome": string,"p_provider_id"?: string,"p_result": string }; Returns: boolean
                           },
"household_activity":
{ Args: { "p_before"?: number,"p_household_id": number,"p_limit"?: number }; Returns: {
              "actor_name": string,"category": string,"id": number,"kind": string,"minimum": string,"new_quantity": string,"occurred_at": string,"old_quantity": string,"previous_category": string,"previous_minimum": string,"previous_name": string,"previous_target": string,"previous_unit": string,"product_id": number,"product_name": string,"target": string,"this_session": boolean,"unit": string
            }[]
                           },
"household_invitation_is_available":
{ Args: { "p_token": string }; Returns: boolean
                           },
"household_session_is_valid":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"latest_pantry_action":
{ Args: { "p_household_id": number }; Returns: {
              "category": string,"kind": string,"minimum": string,"new_quantity": string,"old_quantity": string,"previous_name": string,"previous_unit": string,"product_name": string,"status": string,"target": string,"thresholds_changed": boolean,"token": string,"unit": string
            }[]
                           },
"list_household_members":
{ Args: { "p_household_id"?: number }; Returns: {
              "is_self": boolean,"membership_id": number,"name": string,"role": string
            }[]
                           },
"record_stock_movement":
{ Args: { "p_amount": string,"p_expected_unit": string,"p_expected_version"?: string,"p_household_id": number,"p_movement_type": string,"p_product_id": number,"p_request_id": string }; Returns: string
                           },
"redeem_household_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"reminder_settings":
{ Args: { "p_membership_id": number }; Returns: {
              "subscribed": boolean,"time_zone": string,"verified_email": string
            }[]
                           },
"revoke_household_invitation":
{ Args: { "p_invitation_id": string }; Returns: boolean
                           },
"save_product":
{ Args: { "p_category_id": number,"p_expected_unit"?: string,"p_household_id": number,"p_minimum"?: string,"p_name": string,"p_product_id"?: number,"p_replenish": boolean,"p_target"?: string,"p_unit": string }; Returns: number
                           },
"set_reminder_consent":
{ Args: { "p_enabled": boolean,"p_membership_id": number }; Returns: string
                           },
"set_reminder_time_zone":
{ Args: { "p_membership_id": number,"p_time_zone": string }; Returns: string
                           },
"undo_pantry_action":
{ Args: { "p_household_id": number,"p_token": string }; Returns: string
                           },
"unsubscribe_reminder_digest":
{ Args: { "p_consent_id": string }; Returns: undefined
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
