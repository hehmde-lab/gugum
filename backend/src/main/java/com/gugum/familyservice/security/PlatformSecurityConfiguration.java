package com.gugum.familyservice.security;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.servlet.util.matcher.MvcRequestMatcher;
import org.springframework.security.web.session.SessionManagementFilter;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestHeaderRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.handler.HandlerMappingIntrospector;

@Configuration
@Profile("platform")
@EnableWebSecurity
@EnableMethodSecurity
public class PlatformSecurityConfiguration {
    private static final String MOBILE = "X-Platform-Mobile";

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    @org.springframework.core.annotation.Order(1)
    SecurityFilterChain mobileSecurity(
            HttpSecurity http,
            UserAccountService users,
            HandlerMappingIntrospector mappings,
            @Value("${PLATFORM_MOBILE_CLIENT_ID:}") String clientId,
            @Value("${app.security.bootstrap-owner-subject:}") String bootstrapOwner)
            throws Exception {
        var mvc = new MvcRequestMatcher.Builder(mappings);
        var sync = mvc.pattern("/api/me/sync/**");
        var operations =
                new OrRequestMatcher(
                        sync,
                        mvc.pattern("/api/collections/**"),
                        mvc.pattern(HttpMethod.GET, "/api/auth/me"),
                        mvc.pattern(HttpMethod.GET, "/api/auth/mode"),
                        mvc.pattern(HttpMethod.GET, "/api/users"));
        // Match presence, even for a malformed assertion. Neither raw credentials nor sync
        // requests may fall through to browser authentication.
        return http.securityMatcher(
                        new OrRequestMatcher(
                                new RequestHeaderRequestMatcher(MOBILE),
                                new RequestHeaderRequestMatcher("Authorization"),
                                sync))
                .csrf(csrf -> csrf.disable())
                .sessionManagement(
                        session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(
                        errors ->
                                errors.authenticationEntryPoint(
                                        (req, res, ex) -> res.sendError(401)))
                .authorizeHttpRequests(
                        auth ->
                                auth.dispatcherTypeMatchers(DispatcherType.ERROR)
                                        .permitAll()
                                        .requestMatchers(operations)
                                        .authenticated()
                                        .anyRequest()
                                        .denyAll())
                .addFilterAfter(
                        new PlatformIdentityFilter(
                                users,
                                null,
                                bootstrapOwner,
                                request ->
                                        "gugum-mobile".equals(clientId)
                                                && operations.matches(request)),
                        SessionManagementFilter.class)
                .build();
    }

    @Bean
    SecurityFilterChain platformSecurity(
            HttpSecurity http,
            UserAccountService users,
            @Value("${app.security.public-origin:}") String origin,
            @Value("${app.security.logout-url:}") String logoutUrl,
            @Value("${app.security.bootstrap-owner-subject:}") String bootstrapOwner)
            throws Exception {
        if (!bootstrapOwner.matches("[a-f0-9]{64}")) {
            throw new IllegalStateException(
                    "Bootstrap owner subject must be a 64-character authentik UID");
        }
        URI uri = URI.create(origin);
        if (!"https".equals(uri.getScheme())
                || uri.getHost() == null
                || uri.getUserInfo() != null
                || uri.getQuery() != null
                || uri.getFragment() != null
                || !uri.getPath().isEmpty()) {
            throw new IllegalStateException("PUBLIC_ORIGIN must be an HTTPS origin without a path");
        }
        URI logout = URI.create(logoutUrl);
        if (!"https".equals(logout.getScheme())
                || logout.getHost() == null
                || logout.getUserInfo() != null) {
            throw new IllegalStateException("LOGOUT_URL must be an HTTPS URL");
        }
        CookieCsrfTokenRepository repository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        repository.setCookiePath("/");
        repository.setCookieCustomizer(cookie -> cookie.secure(true).sameSite("Strict"));
        return http.csrf(
                        csrf ->
                                csrf.csrfTokenRepository(repository)
                                        .csrfTokenRequestHandler(
                                                new CsrfTokenRequestAttributeHandler()))
                .sessionManagement(
                        session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(
                        errors ->
                                errors.authenticationEntryPoint(
                                        (req, res, ex) -> res.sendError(401)))
                .authorizeHttpRequests(
                        auth ->
                                auth.dispatcherTypeMatchers(DispatcherType.ERROR)
                                        .permitAll()
                                        .requestMatchers("/api/health", "/actuator/health/**")
                                        .permitAll()
                                        .anyRequest()
                                        .authenticated())
                // Gateway identity is per request. Treating it as a session login clears the
                // browser's CSRF cookie while parallel uploads are still using it.
                .addFilterAfter(
                        new PlatformIdentityFilter(users, origin, bootstrapOwner),
                        SessionManagementFilter.class)
                .build();
    }

    static final class PlatformIdentityFilter extends OncePerRequestFilter {
        private static final String ALIAS_DOMAIN = "@gugum.invalid";
        private final UserAccountService users;
        private final String origin;
        private final RequestMatcher mobileAccess;
        private final String bootstrapOwner;

        PlatformIdentityFilter(UserAccountService users, String origin, String bootstrapOwner) {
            this(users, origin, bootstrapOwner, null);
        }

        PlatformIdentityFilter(
                UserAccountService users,
                String origin,
                String bootstrapOwner,
                RequestMatcher mobileAccess) {
            this.mobileAccess = mobileAccess;
            this.users = users;
            this.origin = origin;
            this.bootstrapOwner = bootstrapOwner;
        }

        @Override
        protected void doFilterInternal(
                HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws IOException, ServletException {
            if (mobileAccess != null) {
                SecurityContextHolder.clearContext();
                if (!mobileAccess.matches(request)
                        || !Collections.list(request.getHeaders(MOBILE))
                                .equals(List.of("gugum-mobile"))
                        || request.getHeader("Origin") != null
                        || request.getHeader("Cookie") != null
                        || request.getCookies() != null
                        || request.getHeader("Authorization") != null) {
                    response.sendError(401);
                    return;
                }
            } else if (!List.of("GET", "HEAD", "OPTIONS", "TRACE").contains(request.getMethod())
                    && (Collections.list(request.getHeaders("Origin")).size() != 1
                            || !origin.equals(request.getHeader("Origin")))) {
                response.sendError(403);
                return;
            }
            List<String> ids = Collections.list(request.getHeaders("X-authentik-uid"));
            List<String> groups = Collections.list(request.getHeaders("X-authentik-groups"));
            List<String> emails = Collections.list(request.getHeaders("X-authentik-email"));
            if (ids.size() == 1
                    && ids.get(0).matches("[a-f0-9]{64}")
                    && groups.size() == 1
                    && groups.get(0).length() <= 4096
                    && validOptionalEmail(emails)) {
                List<String> memberships = List.of(groups.get(0).split("\\|", -1));
                if (memberships.contains("gugum-users")) {
                    // A batch may outlive the gateway session. The client's expected subject can
                    // only veto a request, never establish identity or grant access.
                    List<String> expected =
                            Collections.list(request.getHeaders("X-Gugum-Upload-Subject"));
                    if (!expected.isEmpty() && !expected.equals(ids)) {
                        response.sendError(403);
                        return;
                    }
                    try {
                        String subject = ids.getFirst();
                        String email =
                                emails.isEmpty() || emails.getFirst().isEmpty()
                                        ? memberAlias(subject)
                                        : emails.getFirst();
                        String displayName = PlatformDisplayName.get(request);
                        var user = users.platformPrincipal(email, subject, displayName);
                        if (user.isEnabled()) {
                            UserRole role =
                                    (memberships.contains("gugum-admins")
                                                    || ids.get(0).equals(bootstrapOwner))
                                            ? UserRole.OWNER
                                            : UserRole.MEMBER;
                            AppUserPrincipal principal = new AppUserPrincipal(user, role);
                            SecurityContextHolder.getContext()
                                    .setAuthentication(
                                            new UsernamePasswordAuthenticationToken(
                                                    principal, null, principal.getAuthorities()));
                        }
                    } catch (org.springframework.security.access.AccessDeniedException
                            | UserAccountService.DuplicateEmailException
                            | org.springframework.dao.DataIntegrityViolationException ex) {
                        response.sendError(403);
                        return;
                    }
                }
            }
            chain.doFilter(request, response);
        }

        private static boolean validOptionalEmail(List<String> emails) {
            if (emails.isEmpty()) return true;
            if (emails.size() != 1) return false;
            String email = emails.getFirst();
            return email.isEmpty()
                    || (email.length() <= 320
                            && email.matches("[^\\s@,]+@[^\\s@,]+")
                            && !email.toLowerCase(Locale.ROOT).endsWith(ALIAS_DOMAIN));
        }

        // The gateway authenticates by subject. The local schema also needs a unique display label.
        private static String memberAlias(String subject) {
            try {
                byte[] digest =
                        MessageDigest.getInstance("SHA-256")
                                .digest(subject.getBytes(StandardCharsets.US_ASCII));
                return "member-" + HexFormat.of().formatHex(digest, 0, 8) + ALIAS_DOMAIN;
            } catch (NoSuchAlgorithmException ex) {
                throw new IllegalStateException("SHA-256 unavailable", ex);
            }
        }
    }
}
