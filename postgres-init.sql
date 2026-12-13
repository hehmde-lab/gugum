\getenv app_password POSTGRES_APP_PASSWORD
SELECT format('CREATE ROLE family LOGIN PASSWORD %L', :'app_password') \gexec
ALTER DATABASE family_service OWNER TO family;
