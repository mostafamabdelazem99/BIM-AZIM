require 'net/http'
require 'uri'
require 'digest'
require 'json'

module BimAzim
  module SketchUp
    # Submits "Request a License" (username + email + machine id) to the public BIM-AZIM
    # license-request Google Form's response endpoint, and reads the same Sheet (published as
    # CSV) to answer "is this machine approved?" for the BIM-AZIM Access dialog. No API key or
    # backend of our own needed — see docs/LICENSING.md. Must stay in sync with
    # plugins/Revit/BimAzimPlugin/Core/LicenseService.cs: same form/sheet, same machine-id
    # algorithm, so one physical PC resolves to the same row from any BIM-AZIM plugin.
    module LicenseService
      # TODO(BIM-AZIM setup): replace with the real Google Form response URL, entry IDs, and
      # published-CSV URL — see docs/LICENSING.md.
      GOOGLE_FORM_RESPONSE_URL = 'https://docs.google.com/forms/d/e/REPLACE_WITH_FORM_ID/formResponse'.freeze
      ENTRY_USERNAME = 'entry.REPLACE_WITH_USERNAME_ENTRY_ID'.freeze
      ENTRY_EMAIL = 'entry.REPLACE_WITH_EMAIL_ENTRY_ID'.freeze
      ENTRY_MACHINE_ID = 'entry.REPLACE_WITH_MACHINEID_ENTRY_ID'.freeze
      GOOGLE_SHEET_CSV_URL = 'REPLACE_WITH_PUBLISHED_CSV_URL'.freeze

      def self.device_username
        ENV['USERNAME'] || ENV['USER'] || 'unknown'
      end

      def self.machine_name
        ENV['COMPUTERNAME'] || `hostname`.strip rescue 'unknown'
      end

      # Same algorithm as the Revit/Navisworks/AutoCAD plugins — must stay identical so one
      # physical PC always resolves to the same BIM-XXXX-XXXX-XXXX id.
      def self.machine_id
        require 'win32/registry'
        guid = Win32::Registry::HKEY_LOCAL_MACHINE.open('SOFTWARE\\Microsoft\\Cryptography') do |reg|
          reg['MachineGuid']
        end
        hex = Digest::SHA256.hexdigest(guid).upcase
        "BIM-#{hex[0, 4]}-#{hex[4, 4]}-#{hex[8, 4]}"
      rescue StandardError => e
        warn "BIM-AZIM: failed to read MachineGuid (#{e.message}) - using a name-based fallback"
        fallback = machine_name.hash.abs.to_s(16).upcase.rjust(4, '0')[0, 4]
        "BIM-#{fallback}-0000-0000"
      end

      def self.request_license(username, email)
        uri = URI(GOOGLE_FORM_RESPONSE_URL)
        params = {
          ENTRY_USERNAME => username,
          ENTRY_EMAIL => email,
          ENTRY_MACHINE_ID => machine_id
        }
        response = Net::HTTP.post_form(uri, params)
        response.is_a?(Net::HTTPSuccess) || response.is_a?(Net::HTTPRedirection)
      rescue StandardError => e
        warn "BIM-AZIM: license request failed: #{e.message}"
        false
      end

      # Returns a Hash: { state: :approved|:pending|:rejected|:not_requested|:check_failed,
      # username: String|nil, detail: String|nil }
      def self.check_access
        uri = URI(GOOGLE_SHEET_CSV_URL)
        csv_text = Net::HTTP.get(uri)
        rows = parse_csv(csv_text)
        return { state: :not_requested } if rows.length < 2

        header = rows[0].map { |h| h.strip.downcase }
        machine_idx = header.index('machine id')
        status_idx = header.index('status')
        username_idx = header.index('username')
        return { state: :check_failed, detail: "Sheet has no 'Machine ID' column." } unless machine_idx

        id = machine_id
        match = rows[1..-1].select { |r| r[machine_idx] && r[machine_idx].strip == id }.last
        return { state: :not_requested } unless match

        status = status_idx && match[status_idx] ? match[status_idx].strip.downcase : ''
        state = case status
                when 'approved' then :approved
                when 'rejected' then :rejected
                else :pending
                end
        { state: state, username: username_idx ? match[username_idx] : nil }
      rescue StandardError => e
        { state: :check_failed, detail: e.message }
      end

      # Minimal RFC4180-ish CSV parser — handles quoted fields with embedded commas/quotes.
      def self.parse_csv(text)
        rows = []
        row = []
        field = +''
        in_quotes = false
        i = 0
        while i < text.length
          c = text[i]
          if in_quotes
            if c == '"'
              if text[i + 1] == '"'
                field << '"'
                i += 1
              else
                in_quotes = false
              end
            else
              field << c
            end
          elsif c == '"'
            in_quotes = true
          elsif c == ','
            row << field
            field = +''
          elsif c == "\n"
            row << field
            field = +''
            rows << row
            row = []
          elsif c != "\r"
            field << c
          end
          i += 1
        end
        row << field if field.length.positive? || !row.empty?
        rows << row unless row.empty?
        rows
      end
    end
  end
end
