\getenv app_password POSTGRES_APP_PASSWORD
SELECT format('CREATE ROLE family LOGIN PASSWORD %L', :'app_password') \gexec
SELECT format('ALTER DATABASE %I OWNER TO family', current_database()) \gexec
