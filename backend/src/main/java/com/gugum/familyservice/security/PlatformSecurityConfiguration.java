package com.gugum.familyservice.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.util.Collections;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
@Profile("platform")
@EnableWebSecurity
@EnableMethodSecurity
public class PlatformSecurityConfiguration {
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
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
                                auth.requestMatchers("/api/health", "/actuator/health/**")
                                        .permitAll()
                                        .anyRequest()
                                        .authenticated())
                .addFilterBefore(
                        new PlatformIdentityFilter(users, origin, bootstrapOwner),
                        UsernamePasswordAuthenticationFilter.class)
                .build();
    }

    static final class PlatformIdentityFilter extends OncePerRequestFilter {
        private final UserAccountService users;
        private final String origin;
        private final String bootstrapOwner;

        PlatformIdentityFilter(UserAccountService users, String origin, String bootstrapOwner) {
            this.users = users;
            this.origin = origin;
            this.bootstrapOwner = bootstrapOwner;
        }

        @Override
        protected void doFilterInternal(
                HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws IOException, ServletException {
            if (!List.of("GET", "HEAD", "OPTIONS", "TRACE").contains(request.getMethod())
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
                    && emails.size() == 1
                    && emails.get(0).length() <= 320
                    && emails.get(0).matches("[^\\s@]+@[^\\s@]+")) {
                List<String> memberships = List.of(groups.get(0).split("\\|", -1));
                if (memberships.contains("gugum-users")) {
                    try {
                        var user = users.platformPrincipal(emails.get(0), ids.get(0));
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
                    } catch (UserAccountService.DuplicateEmailException
                            | org.springframework.dao.DataIntegrityViolationException ex) {
                        response.sendError(403);
                        return;
                    }
                }
            }
            chain.doFilter(request, response);
        }
    }
}
